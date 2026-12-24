// Recurring income and bills (salary, rent, subscriptions), and the month summary built on them.
// Messages are in the "budget" namespace. Bill reminders (due dates, paying) are in services/reminders.ts.
import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { cache } from "react";
import * as z from "zod";
import { db } from "@/db";
import { category, recurringItem, user } from "@/db/schema";
import { billsByCategory, FREQUENCIES, monthlyAmount, recurringTotals, spendingBeyondBills } from "@/lib/calculations";
import { currentMonthRange, todayIn } from "@/lib/format";
import { isOneOf, UUID_PATTERN } from "@/lib/forms";
import { authorize } from "@/lib/policy";
import { nextDueDate } from "@/lib/reminders";
import { money, oneOf, text } from "@/lib/validation";
import { refreshBudgetPages, findCategory } from "@/lib/services/categories";
import {
  allFieldErrors,
  badRequest,
  invalid,
  notFound,
  ok,
  parseInput,
  type ServiceContext,
  type ServiceResult,
} from "@/lib/services/core";
import { listExpenses } from "@/lib/services/expenses";
import { findMemberRole } from "@/lib/services/members";
import { clearReminderAlerts } from "@/lib/services/reminders";

// ── Reads ────────────────────────────────────────────────────────────────────

/** Active recurring income and expenses, largest first, with category and member names. */
export async function listRecurringItems(ctx: ServiceContext) {
  authorize(ctx.subject, "household.read");
  const rows = await db
    .select({
      id: recurringItem.id,
      type: recurringItem.type,
      title: recurringItem.title,
      amount: recurringItem.amount,
      frequency: recurringItem.frequency,
      categoryId: recurringItem.categoryId,
      categoryName: category.name,
      memberName: user.name,
    })
    .from(recurringItem)
    .leftJoin(category, eq(category.id, recurringItem.categoryId))
    .leftJoin(user, eq(user.id, recurringItem.memberUserId))
    .where(and(eq(recurringItem.householdId, ctx.householdId), eq(recurringItem.isActive, true)))
    .orderBy(desc(recurringItem.amount), asc(recurringItem.title));
  return rows.map(row => ({ ...row, monthlyAmount: monthlyAmount(row) }));
}

/** One row of listRecurringItems. Derived from the query, so it follows the selected columns. */
export type RecurringItemRow = Awaited<ReturnType<typeof listRecurringItems>>[number];

/**
 * This month so far: recurring items, the month's expenses and what's left (income minus fixed bills
 * minus spending on top of them; expenses in a bill's category only count above that bill, so a
 * bill logged as an expense isn't counted twice). Cached per request: the top bar on every page
 * and the dashboard share one set of queries (React cache() compares arguments by identity, and
 * requireHousehold() returns the same context object for the whole request).
 */
export const monthSummary = cache(async (ctx: ServiceContext) => {
  const month = currentMonthRange(ctx.timezone);
  const [recurring, expenses] = await Promise.all([listRecurringItems(ctx), listExpenses(ctx, { from: month.start, to: month.end })]);
  const totals = recurringTotals(recurring);
  const spent = Math.round(expenses.reduce((sum, item) => sum + item.amount * 100, 0)) / 100;
  const extra = spendingBeyondBills(
    expenses.map(item => ({ categoryId: item.categoryId, total: item.amount })),
    billsByCategory(recurring),
  );
  const net = Math.round((totals.income - totals.expenses - extra) * 100) / 100;
  return { month, recurring, expenses, totals, spent, net };
});

// ── Changes ──────────────────────────────────────────────────────────────────

export const MAX_RECURRING_TITLE_LENGTH = 120;
const RECURRING_TYPES = ["income", "expense"] as const;

/** A new recurring item; the title's "missing" message depends on whether it's income or a bill. */
export const recurringItemSchema = (type: (typeof RECURRING_TYPES)[number]) =>
  z.object({
    title: text({
      max: MAX_RECURRING_TITLE_LENGTH,
      required: type === "income" ? "errors.describeIncome" : "errors.nameBill",
      tooLong: "errors.nameTooLong",
    }),
    amount: money("errors.amount"),
    frequency: oneOf(FREQUENCIES, "errors.chooseFrequency"),
    categoryId: z.string(),
    memberUserId: z.string(),
  });

export type RecurringItemInput = z.input<ReturnType<typeof recurringItemSchema>> & { type: string };

/** Adds income (optionally whose) or a bill (with its category). */
export async function createRecurringItem(ctx: ServiceContext, { type, ...input }: RecurringItemInput): Promise<ServiceResult> {
  authorize(ctx.subject, "recurring.manage");
  if (!isOneOf(RECURRING_TYPES, type)) return badRequest("errors.generic");
  const parsed = parseInput(recurringItemSchema(type), input);

  // A bill needs one of the household's categories; income may name one of its members.
  const [category, memberRole] = await Promise.all([
    type === "expense" ? findCategory(ctx.householdId, input.categoryId) : null,
    type === "income" && input.memberUserId ? findMemberRole(ctx.householdId, input.memberUserId) : null,
  ]);
  const failed = allFieldErrors(parsed, {
    ...(type === "expense" && !category ? { categoryId: { key: "errors.chooseCategory" } } : {}),
    ...(type === "income" && input.memberUserId && !memberRole ? { memberUserId: { key: "errors.chooseMember" } } : {}),
  });
  // `failed` covers the parse result; repeating it lets TypeScript narrow `parsed`.
  if (failed || !parsed.ok) return failed ?? invalid({});
  const values = parsed.data;
  const categoryId = category?.id ?? null;
  const memberUserId = memberRole ? values.memberUserId : null;

  await db.insert(recurringItem).values({
    householdId: ctx.householdId,
    type,
    title: values.title,
    amount: values.amount,
    frequency: values.frequency,
    categoryId,
    memberUserId,
    startsOn: todayIn(ctx.timezone),
  });
  await refreshBudgetPages(ctx);
  return ok();
}

/** A bill's category decides which logged expenses it covers (see spendingBeyondBills), so it can be changed. */
export async function updateBillCategory(
  ctx: ServiceContext,
  { itemId, categoryId }: { itemId: string; categoryId: string },
): Promise<ServiceResult<{ categoryName: string }>> {
  authorize(ctx.subject, "recurring.manage");
  if (!UUID_PATTERN.test(itemId)) return notFound("errors.billGone");
  const found = await findCategory(ctx.householdId, categoryId);
  if (!found) return badRequest("errors.chooseCategory");

  const updated = await db
    .update(recurringItem)
    .set({ categoryId: found.id })
    .where(and(eq(recurringItem.id, itemId), eq(recurringItem.householdId, ctx.householdId), eq(recurringItem.type, "expense")))
    .returning({ id: recurringItem.id });
  if (!updated.length) return notFound("errors.billGone");
  await refreshBudgetPages(ctx);
  return ok({ categoryName: found.name });
}

export async function deleteRecurringItem(ctx: ServiceContext, itemId: string): Promise<ServiceResult> {
  authorize(ctx.subject, "recurring.manage");
  if (!UUID_PATTERN.test(itemId)) return notFound("errors.itemGone");
  const [removed] = await db
    .delete(recurringItem)
    .where(and(eq(recurringItem.id, itemId), eq(recurringItem.householdId, ctx.householdId)))
    .returning({
      id: recurringItem.id,
      dueOn: recurringItem.dueOn,
      frequency: recurringItem.frequency,
      paidThrough: recurringItem.paidThrough,
    });
  if (!removed) return notFound("errors.itemGone");
  // Nobody should be told, or emailed, that a removed bill is due.
  await clearReminderAlerts(ctx.householdId, "bill", removed.id, nextDueDate(removed));
  await refreshBudgetPages(ctx);
  return ok();
}
