// Day-to-day expenses: the lists, search and totals behind the dashboard, Transactions and
// Insights pages, and adding, changing or deleting one.
import "server-only";
import { and, asc, desc, eq, gte, ilike, lt, lte, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { db } from "@/db";
import { category, expense, user } from "@/db/schema";
import { expenseName, NO_EXPENSE_TITLE, todayIn } from "@/lib/format";
import { UUID_PATTERN } from "@/lib/forms";
import { announce, liveMessage } from "@/lib/live";
import { authorize, can } from "@/lib/policy";
import type { TransactionFilters, TransactionSort } from "@/lib/transaction-filters";
import { isoDate, money, text } from "@/lib/validation";
import { findCategory } from "@/lib/services/categories";
import { allFieldErrors, conflict, invalid, notFound, ok, parseInput, type ServiceContext, type ServiceResult } from "@/lib/services/core";
import { findMemberRole } from "@/lib/services/members";
import { checkBudgetAlert } from "@/lib/services/notifications";

/** A date range [from, to) as "YYYY-MM-DD" strings. */
export type DateRange = { from: string; to: string };

// ── Reads ────────────────────────────────────────────────────────────────────

/** The date of the household's earliest expense ("YYYY-MM-DD"), or null if there are none. */
export async function firstExpenseDate(ctx: ServiceContext): Promise<string | null> {
  authorize(ctx.subject, "household.read");
  const [row] = await db
    .select({ first: sql<string | null>`min(${expense.spentOn})::text` })
    .from(expense)
    .where(eq(expense.householdId, ctx.householdId));
  return row?.first ?? null;
}

/** What the "expense.delete" rule looks at, selected with every list of expenses. */
const deleteAttributes = { createdByUserId: expense.createdByUserId, createdAt: expense.createdAt, spentOn: expense.spentOn };

/**
 * Adds `canDelete` and `canUpdate` to each row: whether the current user may delete or change it
 * (lib/policy.ts), so the pages show the buttons only where they would work. The service checks again.
 */
function withCanDelete<Row extends { createdByUserId: string | null; createdAt: Date; spentOn: string }>(ctx: ServiceContext, rows: Row[]) {
  return rows.map(({ createdByUserId, createdAt, ...row }) => {
    const item = { householdId: ctx.householdId, createdByUserId, createdAt, spentOn: row.spentOn };
    return { ...row, canDelete: can(ctx.subject, "expense.delete", item), canUpdate: can(ctx.subject, "expense.update", item) };
  });
}

/** Expenses with spent_on in [from, to), newest first, with category and payer names. */
export async function listExpenses(ctx: ServiceContext, { from, to }: DateRange) {
  authorize(ctx.subject, "household.read");
  const rows = await db
    .select({
      id: expense.id,
      title: expense.title,
      amount: expense.amount,
      categoryId: expense.categoryId,
      categoryName: category.name,
      paidByName: user.name,
      ...deleteAttributes,
    })
    .from(expense)
    .innerJoin(category, eq(category.id, expense.categoryId))
    .leftJoin(user, eq(user.id, expense.paidByUserId))
    .where(and(eq(expense.householdId, ctx.householdId), gte(expense.spentOn, from), lt(expense.spentOn, to)))
    .orderBy(desc(expense.spentOn), desc(expense.createdAt));
  return withCanDelete(ctx, rows);
}

export const TRANSACTIONS_PAGE_SIZE = 25;

const TRANSACTION_SORTS: Record<TransactionSort, (AnyColumn | SQL)[]> = {
  date: [expense.spentOn, expense.createdAt],
  amount: [expense.amount, expense.createdAt],
  title: [sql`lower(${expense.title})`, expense.spentOn],
  category: [sql`lower(${category.name})`, expense.spentOn],
};

/**
 * One page of expenses matching the filters, plus the count and total of ALL matches.
 * filters: { from, to (inclusive "YYYY-MM-DD" or null), categoryId, paidByUserId, q, sort, dir, page }
 */
export async function searchExpenses(ctx: ServiceContext, filters: TransactionFilters) {
  authorize(ctx.subject, "household.read");
  const conditions: SQL[] = [eq(expense.householdId, ctx.householdId)];
  if (filters.from) conditions.push(gte(expense.spentOn, filters.from));
  if (filters.to) conditions.push(lte(expense.spentOn, filters.to));
  if (filters.categoryId) conditions.push(eq(expense.categoryId, filters.categoryId));
  if (filters.paidByUserId) conditions.push(eq(expense.paidByUserId, filters.paidByUserId));
  if (filters.q) {
    // Escape LIKE wildcards so "50%" matches literally.
    const pattern = `%${filters.q.replace(/[\\%_]/g, "\\$&")}%`;
    conditions.push(ilike(expense.title, pattern));
  }
  const where = and(...conditions);

  const [summary] = await db
    .select({ count: sql`count(*)`.mapWith(Number), total: sql`coalesce(sum(${expense.amount}), 0)`.mapWith(Number) })
    .from(expense)
    .where(where);

  const direction = filters.dir === "asc" ? asc : desc;
  const rows = await db
    .select({
      id: expense.id,
      title: expense.title,
      amount: expense.amount,
      categoryId: expense.categoryId,
      categoryName: category.name,
      paidByUserId: expense.paidByUserId,
      paidByName: user.name,
      ...deleteAttributes,
    })
    .from(expense)
    .innerJoin(category, eq(category.id, expense.categoryId))
    .leftJoin(user, eq(user.id, expense.paidByUserId))
    .where(where)
    .orderBy(...TRANSACTION_SORTS[filters.sort].map(column => direction(column)), desc(expense.id))
    .limit(TRANSACTIONS_PAGE_SIZE)
    .offset((filters.page - 1) * TRANSACTIONS_PAGE_SIZE);

  return { rows: withCanDelete(ctx, rows), count: summary.count, total: Math.round(summary.total * 100) / 100 };
}

/**
 * Spending per month for spent_on in [from, to): [{ month: "YYYY-MM-01", total, byCategory: [{ categoryId, total }] }].
 * Months without expenses are left out.
 */
export async function monthlySpending(ctx: ServiceContext, { from, to }: DateRange) {
  authorize(ctx.subject, "household.read");
  const month = sql<string>`to_char(date_trunc('month', ${expense.spentOn}), 'YYYY-MM-01')`;
  const rows = await db
    .select({ month, categoryId: expense.categoryId, total: sql`sum(${expense.amount})`.mapWith(Number) })
    .from(expense)
    .where(and(eq(expense.householdId, ctx.householdId), gte(expense.spentOn, from), lt(expense.spentOn, to)))
    .groupBy(month, expense.categoryId);
  const months = new Map<string, { month: string; cents: number; byCategory: { categoryId: string; total: number }[] }>();
  for (const row of rows) {
    const entry = months.get(row.month) ?? { month: row.month, cents: 0, byCategory: [] };
    const total = Math.round(row.total * 100);
    entry.cents += total;
    entry.byCategory.push({ categoryId: row.categoryId, total: total / 100 });
    months.set(row.month, entry);
  }
  return [...months.values()].map(({ cents, ...entry }) => ({ ...entry, total: cents / 100 }));
}

/** Total spending per category for spent_on in [from, to), largest first. */
export async function spendingByCategory(ctx: ServiceContext, { from, to }: DateRange) {
  authorize(ctx.subject, "household.read");
  const total = sql`sum(${expense.amount})`.mapWith(Number);
  const rows = await db
    .select({ id: category.id, name: category.name, total })
    .from(expense)
    .innerJoin(category, eq(category.id, expense.categoryId))
    .where(and(eq(expense.householdId, ctx.householdId), gte(expense.spentOn, from), lt(expense.spentOn, to)))
    .groupBy(category.id, category.name)
    .orderBy(desc(total));
  return rows.map(row => ({ ...row, total: Math.round(row.total * 100) / 100 }));
}

// ── Changes ──────────────────────────────────────────────────────────────────

export const MAX_EXPENSE_TITLE_LENGTH = 120;

/**
 * A new expense, as the form sends it. Messages are in the "dashboard" namespace.
 * A factory, because "not in the future" depends on today's date in the household's timezone.
 */
export const expenseSchema = (today: string) =>
  z.object({
    // Optional: without a description the expense goes by its category.
    title: text({ max: MAX_EXPENSE_TITLE_LENGTH, tooLong: "actions.titleTooLong" }),
    amount: money("actions.amountInvalid"),
    categoryId: z.string(),
    paidByUserId: z.string(),
    // Empty = today.
    spentOn: z
      .string()
      .transform(date => date || today)
      .pipe(isoDate("actions.dateInvalid"))
      .refine(date => date <= today, { error: "actions.dateFuture" }),
  });

export type ExpenseInput = z.input<ReturnType<typeof expenseSchema>>;

// Adding, changing or deleting an expense changes the dashboard and Transactions pages.
function refreshExpensePages() {
  revalidatePath("/");
  revalidatePath("/transactions");
}

/**
 * The checks an expense's values need, adding or changing one: the schema, a category and payer
 * from this household, and a date in a month the person may change. `keep`: what a saved expense
 * already has may stay: an archived category (it just can't be picked for new ones), and a payer who
 * has since left the household.
 */
async function checkExpenseInput(
  ctx: ServiceContext,
  input: ExpenseInput,
  keep: { categoryId?: string; paidByUserId?: string | null } = {},
) {
  const parsed = parseInput(expenseSchema(todayIn(ctx.timezone)), input);

  // The category and the payer must belong to this household (ids come from the browser).
  const [found, payerRole] = await Promise.all([
    findCategory(ctx.householdId, input.categoryId, { allowArchived: Boolean(keep.categoryId) && input.categoryId === keep.categoryId }),
    input.paidByUserId && input.paidByUserId !== keep.paidByUserId ? findMemberRole(ctx.householdId, input.paidByUserId) : "kept",
  ]);
  const failed = allFieldErrors(parsed, {
    ...(found ? {} : { categoryId: { key: "actions.chooseCategory" } }),
    ...(input.paidByUserId && !payerRole ? { paidByUserId: { key: "actions.chooseMember" } } : {}),
  });
  // `failed` covers both other checks; repeating them lets TypeScript narrow `parsed` and `found`.
  if (failed || !parsed.ok || !found) return { failure: failed ?? invalid({}) } as const;
  const values = parsed.data;
  // Step 3 of core.ts: the rule that needs the input's attributes. A closed month is something the
  // person can fix (pick another date), so it's a message on the field, not an error.
  if (!can(ctx.subject, "expense.createOn", { householdId: ctx.householdId, spentOn: values.spentOn })) {
    return { failure: invalid({ spentOn: { key: "actions.monthClosed" } }) } as const;
  }
  return { values, category: found } as const;
}

/** The budget alert for a category's month; the expense is saved either way. */
async function checkAlert(ctx: ServiceContext, categoryId: string, spentOn: string) {
  try {
    await checkBudgetAlert({ householdId: ctx.householdId, categoryId, spentOn, today: todayIn(ctx.timezone), currency: ctx.currency });
  } catch (error) {
    // A missed alert isn't worth failing the form for.
    console.error("Budget alert check failed", error);
  }
}

/** Adds an expense. Returns its display name ("Bakery", or the category's name without a title). */
export async function createExpense(ctx: ServiceContext, input: ExpenseInput): Promise<ServiceResult<{ name: string; amount: number }>> {
  authorize(ctx.subject, "expense.create");
  const checked = await checkExpenseInput(ctx, input);
  if (checked.failure) return checked.failure;
  const { values, category: found } = checked;

  await db.insert(expense).values({
    householdId: ctx.householdId,
    categoryId: found.id,
    title: values.title || NO_EXPENSE_TITLE,
    amount: values.amount,
    spentOn: values.spentOn,
    paidByUserId: values.paidByUserId || null,
    createdByUserId: ctx.user.id,
  });
  await checkAlert(ctx, found.id, values.spentOn);
  refreshExpensePages();
  const name = expenseName(values.title, found.name);
  await announce(
    ctx,
    "expenses",
    liveMessage("expenseAdded", { name: ctx.user.name, title: name, amount: values.amount, currency: ctx.currency }),
  );
  return ok({ name, amount: values.amount });
}

/**
 * Changes one of the household's expenses, if the policy allows it for this one (lib/policy.ts) and
 * for its new date. Who added it and when stay as they were, so the 24-hour window doesn't restart.
 * An imported expense keeps its bank fingerprint, so importing the same statement again still skips it.
 */
export async function updateExpense(
  ctx: ServiceContext,
  expenseId: string,
  input: ExpenseInput,
): Promise<ServiceResult<{ name: string; amount: number }>> {
  // Checked before the lookup, so a viewer can't probe which ids exist.
  authorize(ctx.subject, "expense.create");
  const gone = notFound("actions.notFound");
  if (!UUID_PATTERN.test(expenseId)) return gone;

  const [found] = await db
    .select({ id: expense.id, categoryId: expense.categoryId, paidByUserId: expense.paidByUserId, ...deleteAttributes })
    .from(expense)
    .where(and(eq(expense.id, expenseId), eq(expense.householdId, ctx.householdId)));
  if (!found) return gone;
  // As with delete: the 24 hours or the month can run out while the dialog is open.
  if (!can(ctx.subject, "expense.update", { householdId: ctx.householdId, ...found })) return conflict("actions.editNotAllowed");

  const checked = await checkExpenseInput(ctx, input, { categoryId: found.categoryId, paidByUserId: found.paidByUserId });
  if (checked.failure) return checked.failure;
  const { values, category: chosen } = checked;

  const [updated] = await db
    .update(expense)
    .set({
      categoryId: chosen.id,
      title: values.title || NO_EXPENSE_TITLE,
      amount: values.amount,
      spentOn: values.spentOn,
      paidByUserId: values.paidByUserId || null,
    })
    .where(and(eq(expense.id, found.id), eq(expense.householdId, ctx.householdId)))
    .returning({ id: expense.id });
  if (!updated) return gone;
  // The new category or month may now be over its limit.
  await checkAlert(ctx, chosen.id, values.spentOn);
  refreshExpensePages();
  const name = expenseName(values.title, chosen.name);
  await announce(ctx, "expenses", liveMessage("expenseUpdated", { name: ctx.user.name, title: name }));
  return ok({ name, amount: values.amount });
}

/** Deletes one of the household's expenses, if the policy allows it for this one (lib/policy.ts). */
export async function deleteExpense(ctx: ServiceContext, expenseId: string): Promise<ServiceResult> {
  // Checked before the lookup, so a viewer can't probe which ids exist.
  authorize(ctx.subject, "expense.create");
  const gone = notFound("actions.notFound");
  if (!UUID_PATTERN.test(expenseId)) return gone;

  // Scoped to the household in SQL too: an id from another household simply isn't found.
  const [found] = await db
    .select({ id: expense.id, title: expense.title, categoryId: expense.categoryId, ...deleteAttributes })
    .from(expense)
    .where(and(eq(expense.id, expenseId), eq(expense.householdId, ctx.householdId)));
  if (!found) return gone;
  // The page only offers Delete where this passes, but time moves on: the 24 hours or the month
  // can run out while the page is open. So a denial here is a message, not a ForbiddenError.
  if (!can(ctx.subject, "expense.delete", { householdId: ctx.householdId, ...found })) return conflict("actions.deleteNotAllowed");

  const [removed] = await db
    .delete(expense)
    .where(and(eq(expense.id, found.id), eq(expense.householdId, ctx.householdId)))
    .returning({ title: expense.title, categoryId: expense.categoryId });
  if (!removed) return gone;
  let title = removed.title;
  if (title === NO_EXPENSE_TITLE) {
    const found = await findCategory(ctx.householdId, removed.categoryId, { allowArchived: true });
    title = expenseName(title, found?.name ?? "");
  }
  refreshExpensePages();
  await announce(ctx, "expenses", liveMessage("expenseDeleted", { name: ctx.user.name, title }));
  return ok();
}
