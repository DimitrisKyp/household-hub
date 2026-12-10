// Reading what Enable Banking sends (lib/enable-banking.ts) into the app's terms: transactions like
// a statement's rows (lib/statement-import.ts), the balance to show, and when a consent needs renewing.
// Pure: no database or network, so every rule here is unit tested.
import { createHash } from "node:crypto";
import type { Balance, BankTransactionData } from "@/lib/enable-banking";
import { formatMoney } from "@/lib/format";
import { firstOpenDay } from "@/lib/policy";
import { cleanDescription, normalizeLabel, type StatementTransaction } from "@/lib/statement-import";

const DAY_MS = 86_400_000;

/** How long a consent is asked for: the bank's maximum, at most 180 days (what PSD2 banks allow). */
export const MAX_CONSENT_DAYS = 180;
/** From this many days before a consent ends, the app asks to reconnect. */
export const RECONNECT_WARNING_DAYS = 14;
/** Each sync reads again this many days before the last one, for transactions the bank books late. */
export const OVERLAP_DAYS = 7;

const cents = (value: number) => Math.round(value * 100);
const addDays = (isoDate: string, days: number) => new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** When to ask the consent to end: the bank's maximum (seconds) or 180 days, whichever is shorter. */
export function consentEnd(maximumSeconds: number | undefined, now: Date) {
  const days = Math.min(MAX_CONSENT_DAYS, maximumSeconds ? Math.floor(maximumSeconds / 86_400) : MAX_CONSENT_DAYS);
  return new Date(now.getTime() + Math.max(1, days) * DAY_MS);
}

export type ConsentState = "active" | "endingSoon" | "ended";

export function consentState(validUntil: Date, now: Date, revoked = false): ConsentState {
  if (revoked || validUntil.getTime() <= now.getTime()) return "ended";
  return validUntil.getTime() - now.getTime() <= RECONNECT_WARNING_DAYS * DAY_MS ? "endingSoon" : "active";
}

/**
 * The first day to read: from the 1st of last month on the first sync (older months are closed for
 * changes, lib/policy.ts), then from a week before the last sync.
 */
export function syncStart(lastSyncedOn: string | null, today: string) {
  const open = firstOpenDay(today);
  if (!lastSyncedOn) return open;
  const overlap = addDays(lastSyncedOn, -OVERLAP_DAYS);
  return overlap > open ? overlap : open;
}

/** Balance types, best first: money available to spend, then the booked balance. */
const BALANCE_PREFERENCE = ["ITAV", "CLAV", "XPCD", "OPAV", "ITBD", "CLBD", "PRCD", "OPBD", "VALU", "INFO"];

/** The balance to show for an account: { amount (may be negative), currency, type }, or null if the bank sent none. */
export function pickBalance(balances: Balance[]) {
  const usable = balances.filter(item => Number.isFinite(Number(item.balance_amount?.amount)));
  if (!usable.length) return null;
  const rank = (type: string) => {
    const index = BALANCE_PREFERENCE.indexOf(type);
    return index === -1 ? BALANCE_PREFERENCE.length : index;
  };
  const best = [...usable].sort((a, b) => rank(a.balance_type) - rank(b.balance_type))[0];
  return { amount: cents(Number(best.balance_amount.amount)) / 100, currency: best.balance_amount.currency, type: best.balance_type };
}

/** The accounts' balances added up per currency: "€1,234.56" (or "€1,000.00 · $20.00"); "" without any. */
export function totalBalances(accounts: { balance: number | null; currency: string }[], locale: string) {
  const totals = new Map<string, number>();
  for (const account of accounts) {
    if (account.balance === null) continue;
    totals.set(account.currency, (totals.get(account.currency) ?? 0) + cents(account.balance));
  }
  return [...totals].map(([currency, total]) => formatMoney(total / 100, currency, locale)).join(" · ");
}

/** "GR16 •••• 7890": enough to tell accounts apart, without showing the whole number. */
export function maskIban(iban: string | null | undefined) {
  const clean = (iban ?? "").replace(/\s+/g, "");
  if (clean.length < 8) return clean || null;
  return `${clean.slice(0, 4)} •••• ${clean.slice(-4)}`;
}

function describe(item: BankTransactionData) {
  const counterparty = item.credit_debit_indicator === "DBIT" ? item.creditor?.name : item.debtor?.name;
  const parts = [(item.remittance_information ?? []).join(" "), counterparty, item.bank_transaction_code?.description, item.note];
  return cleanDescription(parts.find(part => part && part.trim()) ?? "");
}

/**
 * The account's booked transactions, like a statement's rows. Each key is a fingerprint that stays
 * the same at every sync: the bank's entry reference where it sends one (with the account, so two
 * accounts never clash), otherwise the date, amount, direction and description, numbered like a
 * statement's identical rows. `accountKey` must stay the same across reconnections (the account's
 * identification hash, or its IBAN); the account's `uid` doesn't.
 */
export function readBankTransactions(items: BankTransactionData[], accountKey: string): StatementTransaction[] {
  const seen = new Map<string, number>();
  const transactions: StatementTransaction[] = [];
  for (const item of items) {
    if (item.status && item.status !== "BOOK") continue;
    const date = item.booking_date || item.value_date || item.transaction_date;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const amount = Math.abs(cents(Number(item.transaction_amount?.amount)));
    if (!Number.isFinite(amount) || amount === 0) continue;
    const direction = item.credit_debit_indicator === "DBIT" ? "out" : "in";
    const description = describe(item);
    let identity: string;
    if (item.entry_reference) {
      identity = `bank|${accountKey}|ref|${item.entry_reference}`;
    } else {
      const content = [accountKey, date, amount, direction, normalizeLabel(description)].join("|");
      const occurrence = seen.get(content) ?? 0;
      seen.set(content, occurrence + 1);
      identity = `bank|${content}|${occurrence}`;
    }
    transactions.push({ key: createHash("sha256").update(identity).digest("hex"), date, description, amount: amount / 100, direction });
  }
  return transactions;
}
