// Connected bank accounts (Enable Banking, lib/enable-banking.ts): connecting a bank, keeping its
// balances and transactions up to date (the daily job and "Sync now"), and the review list where
// money going out becomes expenses, the same way as a statement import (services/statement-import.ts).
import "server-only";
import { and, asc, count, eq, gt, gte, inArray, isNull, lt } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { db } from "@/db";
import { bankAccount, bankConnection, bankTransaction, expense, household } from "@/db/schema";
import { consentEnd, consentState, maskIban, pickBalance, readBankTransactions, syncStart, type ConsentState } from "@/lib/bank-sync";
import { createCache } from "@/lib/cache";
import {
  createSession,
  deleteSession,
  EnableBankingError,
  getBalances,
  getTransactions,
  isEnableBankingConfigured,
  listAspsps,
  startAuthorization,
  type Aspsp,
  type PsuHeaders,
} from "@/lib/enable-banking";
import { todayIn } from "@/lib/format";
import { authorize, firstOpenDay } from "@/lib/policy";
import { SITE_URL } from "@/lib/site";
import { isTooSoon } from "@/lib/throttle";
import { badRequest, conflict, notFound, ok, type ServiceContext, type ServiceResult } from "@/lib/services/core";
import { importStatement, reviewRows, type ImportResult, type PreviewRow } from "@/lib/services/statement-import";

/** Banks are offered from this country (the app's households are in Greece). */
export const BANK_COUNTRY = "GR";
/** Where the bank sends the person back after they log in (registered in the Enable Banking app). */
export const BANK_CALLBACK_PATH = "/api/bank/callback";
/** "Sync now" at most this often per household: banks limit how often accounts are read. */
const SYNC_NOW_INTERVAL_MS = 60_000;

export const bankConnectionsEnabled = isEnableBankingConfigured;

const cache = createCache();
const DAY_MS = 86_400_000;

/** The banks that can be connected, by name. Kept for a day: the list rarely changes. */
async function availableBanks(): Promise<Aspsp[]> {
  const { data } = await cache.get(`aspsps:${BANK_COUNTRY}`, () => listAspsps(BANK_COUNTRY), { ttlMs: DAY_MS });
  return [...data].sort((a, b) => a.name.localeCompare(b.name));
}

// ── Reading ──────────────────────────────────────────────────────────────────

export type BankAccountView = {
  id: string;
  name: string;
  maskedIban: string | null;
  currency: string;
  balance: number | null;
  balanceAt: Date | null;
};

export type BankConnectionView = {
  id: string;
  bankName: string;
  validUntil: Date;
  state: ConsentState;
  lastSyncedAt: Date | null;
  lastError: string | null;
  accounts: BankAccountView[];
};

/** The household's banks and their accounts' balances, newest connection first. Everyone may see them. */
export async function bankOverview(ctx: ServiceContext): Promise<BankConnectionView[]> {
  authorize(ctx.subject, "household.read");
  const [connections, accounts] = await Promise.all([
    db.select().from(bankConnection).where(eq(bankConnection.householdId, ctx.householdId)).orderBy(asc(bankConnection.createdAt)),
    db.select().from(bankAccount).where(eq(bankAccount.householdId, ctx.householdId)).orderBy(asc(bankAccount.name)),
  ]);
  const now = new Date();
  return connections
    .map(connection => ({
      id: connection.id,
      bankName: connection.bankName,
      validUntil: connection.validUntil,
      state: consentState(connection.validUntil, now, connection.endedAt !== null),
      lastSyncedAt: connection.lastSyncedAt,
      lastError: connection.lastError,
      accounts: accounts
        .filter(account => account.connectionId === connection.id)
        .map(({ id, name, maskedIban, currency, balance, balanceAt }) => ({ id, name, maskedIban, currency, balance, balanceAt })),
    }))
    .filter(connection => connection.accounts.length)
    .reverse();
}

/** How many rows wait on the review list (for the dashboard's link). */
export async function pendingBankCount(ctx: ServiceContext) {
  authorize(ctx.subject, "expense.create");
  const [row] = await db
    .select({ count: count() })
    .from(bankTransaction)
    .where(and(eq(bankTransaction.householdId, ctx.householdId), isNull(bankTransaction.handledAt)));
  return row?.count ?? 0;
}

/** The banks the owner can connect (name only); empty when the bank list can't be loaded. */
export async function connectableBanks(ctx: ServiceContext): Promise<{ banks: string[]; failed: boolean }> {
  authorize(ctx.subject, "bank.manage");
  try {
    return { banks: (await availableBanks()).map(bank => bank.name), failed: false };
  } catch (error) {
    console.error("Enable Banking: bank list failed", error);
    return { banks: [], failed: true };
  }
}

// ── Connecting ───────────────────────────────────────────────────────────────

/**
 * Starts connecting `bankName`: the address of the bank's login page. `state` goes in a cookie and
 * comes back with the person, so the callback knows the answer is for this browser.
 */
export async function startBankConnection(
  ctx: ServiceContext,
  bankName: string,
  { state, language }: { state: string; language: string },
): Promise<ServiceResult<{ url: string }>> {
  authorize(ctx.subject, "bank.manage");
  if (!bankConnectionsEnabled()) return conflict("errors.notConfigured");
  const bank = (await availableBanks()).find(item => item.name === bankName);
  if (!bank) return badRequest("errors.unknownBank");
  const { url } = await startAuthorization({
    aspsp: { name: bank.name, country: bank.country },
    validUntil: consentEnd(bank.maximum_consent_validity, new Date()),
    state,
    redirectUrl: `${SITE_URL}${BANK_CALLBACK_PATH}`,
    language,
  });
  return ok({ url });
}

/**
 * The person is back from the bank with `code`: saves the connection and its accounts, then reads
 * them for the first time. Accounts already known (an earlier connection to the same bank, e.g.
 * before the consent ran out) move to the new one, keeping their history; a connection left with no
 * accounts is ended at the bank and removed.
 */
export async function finishBankConnection(
  ctx: ServiceContext,
  code: string,
  psu: PsuHeaders | undefined,
): Promise<ServiceResult<{ accounts: number }>> {
  authorize(ctx.subject, "bank.manage");
  const session = await createSession(code);
  if (!session.accounts.length) {
    await deleteSession(session.session_id).catch(error => console.error("Enable Banking: ending an empty session failed", error));
    return conflict("errors.noAccounts");
  }

  const replaced = await db.transaction(async tx => {
    const [connection] = await tx
      .insert(bankConnection)
      .values({
        householdId: ctx.householdId,
        sessionId: session.session_id,
        bankName: session.aspsp.name,
        bankCountry: session.aspsp.country,
        validUntil: new Date(session.access.valid_until),
        createdByUserId: ctx.user.id,
      })
      .returning({ id: bankConnection.id });
    const previous = await tx
      .select({ connectionId: bankAccount.connectionId })
      .from(bankAccount)
      .where(eq(bankAccount.householdId, ctx.householdId));
    for (const account of session.accounts) {
      const accountKey = (account.identification_hash || account.account_id?.iban || account.uid).slice(0, 128);
      const values = {
        connectionId: connection.id,
        uid: account.uid,
        name: (account.name || account.product || account.details || session.aspsp.name).slice(0, 120),
        maskedIban: maskIban(account.account_id?.iban),
        currency: (account.currency || ctx.currency).slice(0, 3),
      };
      // One transaction, one connection: a handful of accounts at most.
      // eslint-disable-next-line no-await-in-loop
      await tx
        .insert(bankAccount)
        .values({ householdId: ctx.householdId, accountKey, ...values })
        .onConflictDoUpdate({ target: [bankAccount.householdId, bankAccount.accountKey], set: values });
    }
    // Connections whose accounts all moved to this one.
    const before = new Set(previous.map(row => row.connectionId));
    const after = await tx
      .select({ connectionId: bankAccount.connectionId })
      .from(bankAccount)
      .where(and(eq(bankAccount.householdId, ctx.householdId), inArray(bankAccount.connectionId, [...before, connection.id])));
    const stillUsed = new Set(after.map(row => row.connectionId));
    const empty = [...before].filter(id => !stillUsed.has(id));
    return empty.length
      ? tx
          .delete(bankConnection)
          .where(and(eq(bankConnection.householdId, ctx.householdId), inArray(bankConnection.id, empty)))
          .returning({ sessionId: bankConnection.sessionId })
      : [];
  });

  // The old consents are no longer needed; if the bank doesn't answer, they run out by themselves.
  await Promise.allSettled(replaced.map(row => deleteSession(row.sessionId)));
  const [connection] = await db
    .select({ id: bankConnection.id })
    .from(bankConnection)
    .where(eq(bankConnection.sessionId, session.session_id));
  await syncConnection(connection.id, ctx.timezone, psu);
  revalidateBankPages();
  return ok({ accounts: session.accounts.length });
}

const removeSchema = z.string().uuid();

/** Ends the consent at the bank and removes the connection, its accounts and their review list. Expenses already imported stay. */
export async function removeBankConnection(ctx: ServiceContext, connectionId: unknown): Promise<ServiceResult> {
  authorize(ctx.subject, "bank.manage");
  const parsed = removeSchema.safeParse(connectionId);
  if (!parsed.success) return badRequest("errors.invalid");
  const [removed] = await db
    .delete(bankConnection)
    .where(and(eq(bankConnection.id, parsed.data), eq(bankConnection.householdId, ctx.householdId)))
    .returning({ sessionId: bankConnection.sessionId });
  if (!removed) return notFound("errors.connectionGone");
  await deleteSession(removed.sessionId).catch(error => console.error("Enable Banking: ending a session failed", error));
  revalidateBankPages();
  return ok();
}

// ── Syncing ──────────────────────────────────────────────────────────────────

function revalidateBankPages() {
  revalidatePath("/");
  revalidatePath("/budget");
  revalidatePath("/transactions/import");
}

/**
 * Reads one connection's balances and new transactions. Never throws: a problem is saved on the
 * connection (last_error; ended_at when the consent is over) and the other connections go on.
 */
async function syncConnection(connectionId: string, timezone: string, psu?: PsuHeaders) {
  const accounts = await db.select().from(bankAccount).where(eq(bankAccount.connectionId, connectionId));
  const today = todayIn(timezone);
  try {
    // One account after another: banks limit how many requests they take at once.
    for (const account of accounts) {
      // eslint-disable-next-line no-await-in-loop
      const [balances, items] = await Promise.all([
        getBalances(account.uid, psu),
        getTransactions(account.uid, syncStart(account.syncedThrough, today), psu),
      ]);
      const balance = pickBalance(balances);
      const out = readBankTransactions(items, account.accountKey).filter(item => item.direction === "out");
      // eslint-disable-next-line no-await-in-loop
      await db.transaction(async tx => {
        if (out.length) {
          await tx
            .insert(bankTransaction)
            .values(
              out.map(item => ({
                householdId: account.householdId,
                accountId: account.id,
                key: item.key,
                bookedOn: item.date,
                description: item.description.slice(0, 500),
                amount: item.amount,
              })),
            )
            .onConflictDoNothing({ target: [bankTransaction.householdId, bankTransaction.key] });
        }
        await tx
          .update(bankAccount)
          .set({
            syncedThrough: today,
            ...(balance ? { balance: balance.amount, balanceAt: new Date(), currency: balance.currency.slice(0, 3) } : {}),
          })
          .where(eq(bankAccount.id, account.id));
      });
    }
    await db.update(bankConnection).set({ lastSyncedAt: new Date(), lastError: null }).where(eq(bankConnection.id, connectionId));
    return true;
  } catch (error) {
    const known = error instanceof EnableBankingError;
    console.error("Bank sync failed", connectionId, error);
    await db
      .update(bankConnection)
      .set({
        lastError: (known ? (error.code ?? `HTTP_${error.status}`) : "FAILED").slice(0, 120),
        ...(known && error.consentEnded ? { endedAt: new Date() } : {}),
      })
      .where(eq(bankConnection.id, connectionId));
    return false;
  }
}

/** "Sync now": every connection of the household whose consent is still on, with the person present. */
export async function syncBanksNow(
  ctx: ServiceContext,
  psu: PsuHeaders | undefined,
): Promise<ServiceResult<{ synced: number; failed: number }>> {
  authorize(ctx.subject, "bank.sync");
  if (isTooSoon(`bank-sync:${ctx.householdId}`, SYNC_NOW_INTERVAL_MS)) return conflict("errors.tooSoon");
  const now = new Date();
  const connections = await db
    .select({ id: bankConnection.id })
    .from(bankConnection)
    .where(and(eq(bankConnection.householdId, ctx.householdId), isNull(bankConnection.endedAt), gt(bankConnection.validUntil, now)));
  const results = [];
  // One bank at a time, so a slow one doesn't use up the others' share of the request time.
  // eslint-disable-next-line no-await-in-loop
  for (const connection of connections) results.push(await syncConnection(connection.id, ctx.timezone, psu));
  revalidateBankPages();
  return ok({ synced: results.filter(Boolean).length, failed: results.filter(done => !done).length });
}

/** The daily job: every household's connections whose consent is still on (background reads, no person present). */
export async function runBankSync() {
  if (!bankConnectionsEnabled()) return { connections: 0, failed: 0 };
  const now = new Date();
  const connections = await db
    .select({ id: bankConnection.id, timezone: household.timezone })
    .from(bankConnection)
    .innerJoin(household, eq(household.id, bankConnection.householdId))
    .where(and(isNull(bankConnection.endedAt), gt(bankConnection.validUntil, now)));
  let failed = 0;
  // eslint-disable-next-line no-await-in-loop
  for (const connection of connections) if (!(await syncConnection(connection.id, connection.timezone))) failed++;
  if (connections.length) revalidateBankPages();
  return { connections: connections.length, failed };
}

// ── Reviewing ────────────────────────────────────────────────────────────────

/**
 * Money gone out of the connected accounts and not yet imported or dismissed, checked like a
 * statement's rows: this month's, or with `earlierToo` the earlier ones as well (`earlier` says how
 * many there are). Rows in months closed for the person aren't listed: they couldn't add them.
 */
export async function bankReview(
  ctx: ServiceContext,
  { earlierToo = false } = {},
): Promise<{ rows: PreviewRow[]; otherCategoryId: string; earlier: number }> {
  authorize(ctx.subject, "expense.create");
  const today = todayIn(ctx.timezone);
  const monthStart = `${today.slice(0, 8)}01`;
  const openFrom = ctx.role === "owner" ? null : firstOpenDay(today);
  const from = earlierToo ? openFrom : monthStart;
  const pendingIn = (since: string | null) =>
    and(
      eq(bankTransaction.householdId, ctx.householdId),
      isNull(bankTransaction.handledAt),
      since ? gte(bankTransaction.bookedOn, since) : undefined,
    );
  const [[{ earlier }], pending] = await Promise.all([
    earlierToo
      ? [{ earlier: 0 }]
      : db
          .select({ earlier: count() })
          .from(bankTransaction)
          .where(and(pendingIn(openFrom), lt(bankTransaction.bookedOn, monthStart))),
    db
      .select({
        key: bankTransaction.key,
        date: bankTransaction.bookedOn,
        description: bankTransaction.description,
        amount: bankTransaction.amount,
      })
      .from(bankTransaction)
      .where(pendingIn(from))
      .limit(1000),
  ]);
  return { ...(await reviewRows(ctx, pending, { matchImported: true })), earlier };
}

const keysSchema = z
  .array(z.string().regex(/^[0-9a-f]{64}$/))
  .min(1)
  .max(1000);

/** Imports the chosen rows as expenses (importStatement), then takes them off the review list. */
export async function importBankTransactions(ctx: ServiceContext, input: unknown): Promise<ServiceResult<ImportResult>> {
  const result = await importStatement(ctx, input);
  if (!result.ok) return result;
  const keys = keysSchema.safeParse((input as { rows?: { key?: unknown }[] }).rows?.map(row => row.key));
  if (keys.success) {
    // Only those that are expenses now: a row in a closed month stays on the list.
    const imported = await db
      .select({ key: expense.importKey })
      .from(expense)
      .where(and(eq(expense.householdId, ctx.householdId), inArray(expense.importKey, keys.data)));
    const done = imported.flatMap(row => (row.key ? [row.key] : []));
    if (done.length) {
      await db
        .update(bankTransaction)
        .set({ handledAt: new Date() })
        .where(and(eq(bankTransaction.householdId, ctx.householdId), inArray(bankTransaction.key, done)));
    }
  }
  revalidatePath("/transactions/import");
  return result;
}

/** Takes rows off the review list without adding them (a transfer between own accounts, a refund...). */
export async function dismissBankTransactions(ctx: ServiceContext, input: unknown): Promise<ServiceResult<{ dismissed: number }>> {
  authorize(ctx.subject, "expense.create");
  const keys = keysSchema.safeParse(input);
  if (!keys.success) return badRequest("errors.invalid");
  const dismissed = await db
    .update(bankTransaction)
    .set({ handledAt: new Date() })
    .where(
      and(eq(bankTransaction.householdId, ctx.householdId), inArray(bankTransaction.key, keys.data), isNull(bankTransaction.handledAt)),
    )
    .returning({ id: bankTransaction.id });
  revalidatePath("/transactions/import");
  return ok({ dismissed: dismissed.length });
}
