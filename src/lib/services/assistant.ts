// The AI assistant: the tools the model calls to look up the household's numbers and the app's
// guide, and the record of questions asked (the daily limit). The instructions and the tools' inputs
// are in lib/assistant.ts; the request in app/api/assistant/route.ts.
//
// Every tool reads through the same services as the pages, so the household and the policy checks
// (authorize "household.read") are the ones the pages use: the model sees only what the asker could
// see anyway. Each tool returns plain numbers and names: no ids, no people's names or emails.
import "server-only";
import { and, count, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { aiChatTurn } from "@/db/schema";
import { ToolError } from "@/lib/ai/tools";
import type { AiTool, AiUsage } from "@/lib/ai";
import { recurringTotals } from "@/lib/calculations";
import { MESSAGES } from "@/i18n/messages";
import { APP_GUIDE, guideLabels, labelPath, messageAt } from "@/lib/app-guide";
import { expenseName } from "@/lib/format";
import {
  budgetInput,
  cleanName,
  FIND_EXPENSES_LIMIT,
  findExpensesInput,
  helpInput,
  MAX_SPENDING_MONTHS,
  spendingInput,
  TOOL_DESCRIPTIONS,
  type FindExpensesInput,
  type HelpInput,
  type SpendingInput,
} from "@/lib/assistant";
import { shiftMonth } from "@/lib/month-summary";
import { authorize } from "@/lib/policy";
import { listCategories } from "@/lib/services/categories";
import type { ServiceContext } from "@/lib/services/core";
import { monthlySpending, searchExpenses } from "@/lib/services/expenses";
import { listRecurringItems } from "@/lib/services/recurring";

const round = (value: number) => Math.round(value * 100) / 100;
const monthIndex = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;

type Messages = Parameters<typeof labelPath>[0];

/**
 * The guide's English labels in `locale` ({ "Add expense": "Προσθήκη εξόδου" }), so the answer can
 * name the buttons as that person sees them. Nothing for English, or for labels without a match.
 */
export function translatedLabels(guide: string, locale: string): Record<string, string> | undefined {
  if (locale === "en" || !(locale in MESSAGES)) return undefined;
  const english = MESSAGES.en as unknown as Messages;
  const other = MESSAGES[locale as keyof typeof MESSAGES] as unknown as Messages;
  const entries = guideLabels(guide).flatMap(label => {
    const path = labelPath(english, label);
    const text = path ? messageAt(other, path) : null;
    return text ? [[label, text]] : [];
  });
  return Object.fromEntries(entries);
}

/** The tools for one question, bound to the asker's household; `today` is the household's. */
export function chatTools(ctx: ServiceContext, { today, locale }: { today: string; locale: string }): AiTool[] {
  const thisMonth = `${today.slice(0, 7)}-01`;
  const categoryNames = async () => new Map((await listCategories(ctx, { includeArchived: true })).map(item => [item.id, item.name]));

  const spending: AiTool<SpendingInput> = {
    name: "spending_by_month",
    description: TOOL_DESCRIPTIONS.spending_by_month,
    input: spendingInput,
    async run({ from_month, to_month }) {
      const months = monthIndex(to_month) - monthIndex(from_month) + 1;
      if (months < 1) throw new ToolError("to_month is before from_month.");
      if (months > MAX_SPENDING_MONTHS) throw new ToolError(`At most ${MAX_SPENDING_MONTHS} months at a time.`);
      const from = `${from_month}-01`;
      const [rows, names] = await Promise.all([monthlySpending(ctx, { from, to: shiftMonth(`${to_month}-01`, 1) }), categoryNames()]);
      // Every month in the range, also those without spending (they're 0, not missing data).
      return {
        months: Array.from({ length: months }, (_, offset) => {
          const value = shiftMonth(from, offset);
          const row = rows.find(item => item.month === value);
          return {
            month: value.slice(0, 7),
            ...(value === thisMonth ? { inProgress: true } : value > thisMonth ? { future: true } : {}),
            total: row?.total ?? 0,
            byCategory: (row?.byCategory ?? [])
              .map(item => ({ category: cleanName(names.get(item.categoryId) ?? "?"), total: item.total }))
              .sort((a, b) => b.total - a.total),
          };
        }),
      };
    },
  };

  const findExpenses: AiTool<FindExpensesInput> = {
    name: "find_expenses",
    description: TOOL_DESCRIPTIONS.find_expenses,
    input: findExpensesInput,
    async run({ text, category, from, to, order }) {
      let categoryId = "";
      if (category?.trim()) {
        const categories = await listCategories(ctx, { includeArchived: true });
        const wanted = category.trim().toLocaleLowerCase();
        const match = categories.find(item => item.name.toLocaleLowerCase() === wanted);
        if (!match)
          throw new ToolError(
            `There is no category called "${cleanName(category)}". The categories are: ${categories.map(item => cleanName(item.name)).join(", ")}.`,
          );
        categoryId = match.id;
      }
      const [start, end] = from && to && from > to ? [to, from] : [from, to];
      const found = await searchExpenses(ctx, {
        from: start ?? null,
        to: end ?? null,
        categoryId,
        paidByUserId: "",
        q: text?.trim() ?? "",
        sort: order === "largest" ? "amount" : "date",
        dir: "desc",
        page: 1,
      });
      return {
        matched: found.count,
        total: found.total,
        // The first page of the search (the Transactions page's 25).
        expenses: found.rows.slice(0, FIND_EXPENSES_LIMIT).map(row => ({
          date: row.spentOn,
          title: cleanName(expenseName(row.title, row.categoryName)),
          category: cleanName(row.categoryName),
          amount: row.amount,
        })),
      };
    },
  };

  const budget: AiTool<Record<string, never>> = {
    name: "budget_overview",
    description: TOOL_DESCRIPTIONS.budget_overview,
    input: budgetInput,
    async run() {
      const [categories, spent, recurring] = await Promise.all([
        listCategories(ctx),
        monthlySpending(ctx, { from: thisMonth, to: shiftMonth(thisMonth, 1) }),
        listRecurringItems(ctx),
      ]);
      const byCategory = spent[0]?.byCategory ?? [];
      const totals = recurringTotals(recurring);
      const items = (type: string) =>
        recurring
          .filter(item => item.type === type)
          .map(item => ({ title: cleanName(item.title), perMonth: round(item.monthlyAmount), frequency: item.frequency }));
      return {
        month: thisMonth.slice(0, 7),
        inProgress: true,
        categories: categories.map(item => ({
          category: cleanName(item.name),
          monthlyLimit: item.monthlyLimit,
          spentThisMonth: byCategory.find(row => row.categoryId === item.id)?.total ?? 0,
        })),
        plannedIncomePerMonth: round(totals.income),
        fixedBillsPerMonth: round(totals.expenses),
        income: items("income"),
        bills: items("expense"),
      };
    },
  };

  const help: AiTool<HelpInput> = {
    name: "app_help",
    description: TOOL_DESCRIPTIONS.app_help,
    input: helpInput,
    // The guide is the same for everyone; the asker's role is given so it can say what they may do.
    run: async ({ topic }) => {
      const labels = translatedLabels(APP_GUIDE[topic], locale);
      return {
        topic,
        yourRole: ctx.role,
        guide: APP_GUIDE[topic],
        // The app is in another language: name the buttons and pages by these, not the English ones.
        ...(labels ? { labelsAsTheUserSeesThem: labels } : {}),
      };
    },
  };

  return [spending, findExpenses, budget, help] as AiTool[];
}

/** Questions the household asked in the last 24 hours (the daily limit). */
export async function chatTurnsInLastDay(ctx: ServiceContext) {
  authorize(ctx.subject, "assistant.ask");
  const [row] = await db
    .select({ count: count() })
    .from(aiChatTurn)
    .where(and(eq(aiChatTurn.householdId, ctx.householdId), gte(aiChatTurn.createdAt, sql`now() - interval '24 hours'`)));
  return row?.count ?? 0;
}

/** Records a question that was answered (or declined): who asked, and what it cost. */
export async function recordChatTurn(ctx: ServiceContext, turn: { model: string; steps: number; toolCalls: number } & AiUsage) {
  authorize(ctx.subject, "assistant.ask");
  await db.insert(aiChatTurn).values({ householdId: ctx.householdId, userId: ctx.user.id, ...turn });
}
