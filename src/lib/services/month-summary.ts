// The AI month summary's data: what a month's summary is written from, and the summaries kept in
// month_summary. The prompt and the checks are in lib/month-summary.ts; the request to the model
// in app/api/insights/summary/route.ts.
import "server-only";
import { createHash } from "node:crypto";
import { and, asc, count, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { expense, monthSummary } from "@/db/schema";
import { recurringTotals } from "@/lib/calculations";
import { PROMPT_VERSION, readSummaryContent, shiftMonth, type MonthSummaryContent, type SummaryData } from "@/lib/month-summary";
import { authorize } from "@/lib/policy";
import { listCategories } from "@/lib/services/categories";
import type { ServiceContext } from "@/lib/services/core";
import { monthlySpending } from "@/lib/services/expenses";
import { listRecurringItems } from "@/lib/services/recurring";

/** How many months before are averaged to say what's usual. */
const HISTORY_MONTHS = 3;

/** Everything a summary of `month` ("YYYY-MM-01") is written from. */
export async function loadSummaryData(ctx: ServiceContext, { month, today, locale }: { month: string; today: string; locale: string }) {
  authorize(ctx.subject, "household.read");
  const next = shiftMonth(month, 1);
  const [expenses, history, categories, recurring] = await Promise.all([
    db
      .select({ id: expense.id, spentOn: expense.spentOn, title: expense.title, categoryId: expense.categoryId, amount: expense.amount })
      .from(expense)
      .where(and(eq(expense.householdId, ctx.householdId), gte(expense.spentOn, month), lt(expense.spentOn, next)))
      .orderBy(asc(expense.spentOn), asc(expense.createdAt)),
    monthlySpending(ctx, { from: shiftMonth(month, -HISTORY_MONTHS), to: month }),
    listCategories(ctx, { includeArchived: true }),
    listRecurringItems(ctx),
  ]);

  // "Usual" is the average of the months before that had any spending: a household that started
  // last month has one month of history, not three with two empty ones.
  const historyMonths = history.length;
  const spentThisMonth = (id: string) => expenses.filter(row => row.categoryId === id).reduce((sum, row) => sum + row.amount, 0);
  const spentBefore = (id: string) =>
    history.reduce((sum, row) => sum + (row.byCategory.find(item => item.categoryId === id)?.total ?? 0), 0);
  const round = (value: number) => Math.round(value * 100) / 100;

  const usedIds = new Set([...expenses.map(row => row.categoryId), ...history.flatMap(row => row.byCategory.map(item => item.categoryId))]);
  // Categories this month or the months before touched, or that have a limit to compare with.
  const summaryCategories = categories
    .filter(item => usedIds.has(item.id) || (!item.isArchived && item.monthlyLimit !== null))
    .map(item => ({
      id: item.id,
      name: item.name,
      monthlyLimit: item.monthlyLimit,
      spent: round(spentThisMonth(item.id)),
      previousAverage: historyMonths ? round(spentBefore(item.id) / historyMonths) : null,
    }))
    .sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name));

  const totals = recurringTotals(recurring);
  const data: SummaryData = {
    month,
    today,
    currency: ctx.currency,
    locale,
    incomePerMonth: totals.income,
    billsPerMonth: totals.expenses,
    previousMonths: history.map(row => ({ month: row.month, total: row.total })).sort((a, b) => a.month.localeCompare(b.month)),
    categories: summaryCategories,
    expenses,
  };
  return data;
}

/**
 * Fingerprint of a request: the prompt (so the data and its language), the model and the prompt
 * version. The same fingerprint again means the same question, answered from storage for free; a
 * different model (another provider) writes it again.
 */
export function summaryHash(model: string, prompt: string) {
  return createHash("sha256").update(`${model}\n${PROMPT_VERSION}\n${prompt}`).digest("hex");
}

export type StoredSummary = { content: MonthSummaryContent; dataHash: string; createdAt: Date; model: string };

/** The newest summary of `month` in `locale`, or null. Everyone in the household may read it. */
export async function latestSummary(ctx: ServiceContext, month: string, locale: string): Promise<StoredSummary | null> {
  authorize(ctx.subject, "household.read");
  const [row] = await db
    .select({
      content: monthSummary.content,
      dataHash: monthSummary.dataHash,
      createdAt: monthSummary.createdAt,
      model: monthSummary.model,
    })
    .from(monthSummary)
    .where(and(eq(monthSummary.householdId, ctx.householdId), eq(monthSummary.month, month), eq(monthSummary.locale, locale)))
    .orderBy(desc(monthSummary.createdAt))
    .limit(1);
  const content = row ? readSummaryContent(row.content) : null;
  return row && content ? { ...row, content } : null;
}

/** Summaries the household had written in the last 24 hours (the daily limit). */
export async function summariesInLastDay(ctx: ServiceContext) {
  authorize(ctx.subject, "household.read");
  const [row] = await db
    .select({ count: count() })
    .from(monthSummary)
    .where(and(eq(monthSummary.householdId, ctx.householdId), gte(monthSummary.createdAt, sql`now() - interval '24 hours'`)));
  return row?.count ?? 0;
}

/** Keeps a summary the model has just written. */
export async function saveSummary(
  ctx: ServiceContext,
  summary: {
    month: string;
    locale: string;
    content: MonthSummaryContent;
    dataHash: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
  },
) {
  authorize(ctx.subject, "insights.summarize");
  const [row] = await db
    .insert(monthSummary)
    .values({ householdId: ctx.householdId, createdByUserId: ctx.user.id, ...summary })
    .returning({ createdAt: monthSummary.createdAt });
  return { content: summary.content, dataHash: summary.dataHash, createdAt: row.createdAt, model: summary.model } satisfies StoredSummary;
}
