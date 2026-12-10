// Everything the Excel export (lib/export-workbook.ts, /api/export) puts in the file, read in one go.
// Dated rows (expenses, goal contributions, tasks by due date) are limited to the chosen period;
// the rest (categories, recurring items, goals, bank account balances) are the household's current state.
import "server-only";
import { and, asc, count, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { alias, type PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { bankAccount, bankConnection, category, expense, goal, goalContribution, recurringItem, task, user } from "@/db/schema";
import { GOAL_STATUSES, monthlyAmount } from "@/lib/calculations";
import type { ExportRange } from "@/lib/export-period";
import { authorize } from "@/lib/policy";
import { nextDueDate } from "@/lib/reminders";
import { conflict, ok, type ServiceContext, type ServiceResult } from "@/lib/services/core";

/**
 * Most expenses one file may hold. A file is built in memory in one request, so its size has to
 * have a limit; a household reaching it can export a shorter period. (Excel's own limit is ~1M rows.)
 */
export const EXPORT_MAX_EXPENSES = 50_000;

/** `column` within [from, to); no condition for an open side. */
function within(column: PgColumn, { from, to }: ExportRange): SQL | undefined {
  return and(from ? gte(column, from) : undefined, to ? lt(column, to) : undefined);
}

const paidBy = alias(user, "paid_by");
const member = alias(user, "member");
const assignee = alias(user, "assignee");
const doneBy = alias(user, "done_by");
const contributor = alias(user, "contributor");

/**
 * All the household's data for the export, or a conflict when the period holds too many expenses.
 * Owners and editors only ("household.export"): the file leaves the app.
 */
export async function loadExportData(ctx: ServiceContext, range: ExportRange): Promise<ServiceResult<ExportData>> {
  authorize(ctx.subject, "household.export");
  const { householdId, timezone } = ctx;

  // Counted first, so an oversized period is refused before anything big is loaded.
  const [{ expenseCount }] = await db
    .select({ expenseCount: count() })
    .from(expense)
    .where(and(eq(expense.householdId, householdId), within(expense.spentOn, range)));
  if (expenseCount > EXPORT_MAX_EXPENSES) return conflict("errors.tooManyRows", { max: EXPORT_MAX_EXPENSES });

  // A read with no side effects: the queries can run side by side.
  const [expenses, categories, recurring, tasks, goals, contributions, bankAccounts] = await Promise.all([
    db
      .select({
        id: expense.id,
        spentOn: expense.spentOn,
        title: expense.title,
        categoryId: expense.categoryId,
        categoryName: category.name,
        amount: expense.amount,
        paidByName: paidBy.name,
        notes: expense.notes,
      })
      .from(expense)
      .innerJoin(category, eq(category.id, expense.categoryId))
      .leftJoin(paidBy, eq(paidBy.id, expense.paidByUserId))
      .where(and(eq(expense.householdId, householdId), within(expense.spentOn, range)))
      .orderBy(asc(expense.spentOn), asc(expense.createdAt)),

    db
      .select({ id: category.id, name: category.name, monthlyLimit: category.monthlyLimit, isArchived: category.isArchived })
      .from(category)
      .where(eq(category.householdId, householdId))
      .orderBy(asc(category.isArchived), asc(category.name)),

    db
      .select({
        id: recurringItem.id,
        type: recurringItem.type,
        title: recurringItem.title,
        categoryName: category.name,
        amount: recurringItem.amount,
        frequency: recurringItem.frequency,
        memberName: member.name,
        startsOn: recurringItem.startsOn,
        endsOn: recurringItem.endsOn,
        isActive: recurringItem.isActive,
        dueOn: recurringItem.dueOn,
        paidThrough: recurringItem.paidThrough,
        remindDaysBefore: recurringItem.remindDaysBefore,
      })
      .from(recurringItem)
      .leftJoin(category, eq(category.id, recurringItem.categoryId))
      .leftJoin(member, eq(member.id, recurringItem.memberUserId))
      .where(eq(recurringItem.householdId, householdId))
      .orderBy(asc(recurringItem.type), asc(recurringItem.title)),

    db
      .select({
        id: task.id,
        title: task.title,
        kind: task.kind,
        amount: task.amount,
        dueOn: task.dueOn,
        repeat: task.repeat,
        remindDaysBefore: task.remindDaysBefore,
        assigneeName: assignee.name,
        // The day it was done in the household's timezone, like every other date in the file.
        doneOn: sql<string | null>`to_char(${task.doneAt} at time zone ${timezone}, 'YYYY-MM-DD')`,
        doneByName: doneBy.name,
      })
      .from(task)
      .leftJoin(assignee, eq(assignee.id, task.assigneeUserId))
      .leftJoin(doneBy, eq(doneBy.id, task.doneByUserId))
      .where(and(eq(task.householdId, householdId), within(task.dueOn, range)))
      .orderBy(asc(task.dueOn), asc(task.title)),

    db
      .select({
        id: goal.id,
        name: goal.name,
        status: goal.status,
        targetAmount: goal.targetAmount,
        targetDate: goal.targetDate,
        saved: sql`coalesce(sum(${goalContribution.amount}), 0)`.mapWith(Number),
        ownerName: user.name,
        note: goal.note,
      })
      .from(goal)
      .leftJoin(goalContribution, eq(goalContribution.goalId, goal.id))
      .leftJoin(user, eq(user.id, goal.ownerUserId))
      // Cancelled goals are hidden in the app too (GOAL_STATUSES).
      .where(and(eq(goal.householdId, householdId), inArray(goal.status, GOAL_STATUSES)))
      .groupBy(goal.id, user.name)
      .orderBy(asc(goal.status), asc(goal.name)),

    db
      .select({
        id: goalContribution.id,
        goalId: goalContribution.goalId,
        goalName: goal.name,
        contributedOn: goalContribution.contributedOn,
        amount: goalContribution.amount,
        userName: contributor.name,
        note: goalContribution.note,
      })
      .from(goalContribution)
      // goal_contribution has no household_id: it belongs to a household through its goal, so the
      // join is what keeps other households' rows out.
      .innerJoin(goal, eq(goal.id, goalContribution.goalId))
      .leftJoin(contributor, eq(contributor.id, goalContribution.userId))
      .where(and(eq(goal.householdId, householdId), inArray(goal.status, GOAL_STATUSES), within(goalContribution.contributedOn, range)))
      .orderBy(asc(goalContribution.contributedOn), asc(goalContribution.createdAt)),

    db
      .select({
        id: bankAccount.id,
        bankName: bankConnection.bankName,
        name: bankAccount.name,
        maskedIban: bankAccount.maskedIban,
        currency: bankAccount.currency,
        balance: bankAccount.balance,
        balanceAt: bankAccount.balanceAt,
      })
      .from(bankAccount)
      .innerJoin(bankConnection, eq(bankConnection.id, bankAccount.connectionId))
      .where(eq(bankAccount.householdId, householdId))
      .orderBy(asc(bankConnection.bankName), asc(bankAccount.name)),
  ]);

  return ok({
    expenses,
    categories,
    recurring: recurring.map(row => ({
      ...row,
      monthlyAmount: monthlyAmount(row),
      // Only bills have reminders; an ended or paused one has no next due date.
      nextDueOn: row.type === "expense" && row.isActive ? nextDueDate(row) : null,
    })),
    tasks,
    goals: goals.map(row => ({ ...row, saved: Math.round(row.saved * 100) / 100 })),
    contributions,
    bankAccounts,
  });
}

/** What loadExportData returns: plain rows, one list per sheet. */
export type ExportData = {
  expenses: {
    id: string;
    spentOn: string;
    title: string;
    categoryId: string;
    categoryName: string;
    amount: number;
    paidByName: string | null;
    notes: string | null;
  }[];
  categories: { id: string; name: string; monthlyLimit: number | null; isArchived: boolean }[];
  recurring: {
    id: string;
    type: "income" | "expense";
    title: string;
    categoryName: string | null;
    amount: number;
    frequency: "weekly" | "monthly" | "yearly";
    monthlyAmount: number;
    memberName: string | null;
    startsOn: string;
    endsOn: string | null;
    isActive: boolean;
    nextDueOn: string | null;
    remindDaysBefore: number;
  }[];
  tasks: {
    id: string;
    title: string;
    kind: string;
    amount: number | null;
    dueOn: string;
    repeat: string | null;
    remindDaysBefore: number;
    assigneeName: string | null;
    doneOn: string | null;
    doneByName: string | null;
  }[];
  goals: {
    id: string;
    name: string;
    status: string;
    targetAmount: number;
    targetDate: string | null;
    saved: number;
    ownerName: string | null;
    note: string | null;
  }[];
  contributions: {
    id: string;
    goalId: string;
    goalName: string;
    contributedOn: string;
    amount: number;
    userName: string | null;
    note: string | null;
  }[];
  /** The connected bank accounts, with the balance at their last sync (null before the first one). */
  bankAccounts: {
    id: string;
    bankName: string;
    name: string;
    maskedIban: string | null;
    currency: string;
    balance: number | null;
    balanceAt: Date | null;
  }[];
};
