// Savings goals and the money put towards (or taken back from) them. Messages are in "goals".
import "server-only";
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { db, type Transaction } from "@/db";
import { goal, goalContribution, user } from "@/db/schema";
import { GOAL_STATUSES } from "@/lib/calculations";
import { todayIn } from "@/lib/format";
import { isOneOf, UUID_PATTERN } from "@/lib/forms";
import { announce, liveMessage, type LiveMessage } from "@/lib/live";
import { goalReachedMessage } from "@/lib/notification-messages";
import { authorize, can } from "@/lib/policy";
import { money, optionalIsoDate, optionalMoney, text } from "@/lib/validation";
import { badRequest, invalid, notFound, ok, parseInput, type ServiceContext, type ServiceResult } from "@/lib/services/core";
import type { DateRange } from "@/lib/services/expenses";
import { memberIds, notify } from "@/lib/services/notifications";

// ── Reads ────────────────────────────────────────────────────────────────────

const CONTRIBUTIONS_SHOWN_PER_GOAL = 10;

/**
 * Goals with the amount saved so far (sum of contributions), the day they were created
 * ("YYYY-MM-DD" in the household timezone) and their latest contributions.
 * Active goals first, then paused, then completed; newest first within each.
 */
export async function listGoals(ctx: ServiceContext) {
  authorize(ctx.subject, "household.read");
  const saved = sql`coalesce(sum(${goalContribution.amount}), 0)`.mapWith(Number);
  const goals = await db
    .select({
      id: goal.id,
      name: goal.name,
      note: goal.note,
      targetAmount: goal.targetAmount,
      targetDate: goal.targetDate,
      status: goal.status,
      ownerUserId: goal.ownerUserId,
      createdOn: sql<string>`to_char(${goal.createdAt} at time zone ${ctx.timezone}, 'YYYY-MM-DD')`,
      saved,
    })
    .from(goal)
    .leftJoin(goalContribution, eq(goalContribution.goalId, goal.id))
    .where(and(eq(goal.householdId, ctx.householdId), inArray(goal.status, GOAL_STATUSES)))
    .groupBy(goal.id)
    .orderBy(sql`case ${goal.status} when 'active' then 0 when 'paused' then 1 else 2 end`, desc(goal.createdAt));
  if (!goals.length) return [];

  const contributions = await db
    .select({
      id: goalContribution.id,
      goalId: goalContribution.goalId,
      amount: goalContribution.amount,
      contributedOn: goalContribution.contributedOn,
      note: goalContribution.note,
      userName: user.name,
    })
    .from(goalContribution)
    .leftJoin(user, eq(user.id, goalContribution.userId))
    .where(
      inArray(
        goalContribution.goalId,
        goals.map(item => item.id),
      ),
    )
    .orderBy(desc(goalContribution.contributedOn), desc(goalContribution.createdAt));

  const byGoal = new Map<string, typeof contributions>();
  for (const item of contributions) {
    let list = byGoal.get(item.goalId);
    if (!list) {
      list = [];
      byGoal.set(item.goalId, list);
    }
    list.push(item);
  }
  return goals.map(item => ({
    ...item,
    saved: Math.round(item.saved * 100) / 100,
    contributionCount: byGoal.get(item.id)?.length ?? 0,
    contributions: (byGoal.get(item.id) ?? []).slice(0, CONTRIBUTIONS_SHOWN_PER_GOAL),
  }));
}

/**
 * Net contributions per goal per month for contributed_on in [from, to):
 * Map of goalId → Map of "YYYY-MM-01" → amount (withdrawals count as negative).
 */
export async function goalContributionsByMonth(ctx: ServiceContext, { from, to }: DateRange) {
  authorize(ctx.subject, "household.read");
  const month = sql<string>`to_char(date_trunc('month', ${goalContribution.contributedOn}), 'YYYY-MM-01')`;
  const rows = await db
    .select({ goalId: goalContribution.goalId, month, total: sql`sum(${goalContribution.amount})`.mapWith(Number) })
    .from(goalContribution)
    .innerJoin(goal, eq(goal.id, goalContribution.goalId))
    .where(and(eq(goal.householdId, ctx.householdId), gte(goalContribution.contributedOn, from), lt(goalContribution.contributedOn, to)))
    .groupBy(goalContribution.goalId, month);

  const byGoal = new Map<string, Map<string, number>>();
  for (const row of rows) {
    let months = byGoal.get(row.goalId);
    if (!months) {
      months = new Map();
      byGoal.set(row.goalId, months);
    }
    months.set(row.month, Math.round(row.total * 100) / 100);
  }
  return byGoal;
}

// ── Changes ──────────────────────────────────────────────────────────────────

export const MAX_GOAL_NAME_LENGTH = 120;
export const MAX_GOAL_NOTE_LENGTH = 500;

// Goals also appear on the dashboard; everyone else's pages are refreshed too.
async function refreshGoalPages(ctx: ServiceContext, message: LiveMessage = liveMessage("goalsUpdated", { name: ctx.user.name })) {
  revalidatePath("/goals");
  revalidatePath("/");
  await announce(ctx, "goals", message);
}

async function findGoal(householdId: string, goalId: string) {
  if (!UUID_PATTERN.test(goalId)) return null;
  const [row] = await db
    .select({ id: goal.id, name: goal.name })
    .from(goal)
    .where(and(eq(goal.id, goalId), eq(goal.householdId, householdId)));
  return row ?? null;
}

const note = text({ max: MAX_GOAL_NOTE_LENGTH, tooLong: "actions.noteTooLong" });

/** A new goal. A factory, because the target date must be after today in the household's timezone. */
export const goalSchema = (today: string) =>
  z.object({
    name: text({ max: MAX_GOAL_NAME_LENGTH, required: "actions.nameMissing", tooLong: "actions.nameTooLong" }),
    targetAmount: money("actions.targetInvalid"),
    targetDate: optionalIsoDate("actions.dateInvalid").refine(date => date === null || date > today, { error: "actions.dateNotFuture" }),
    // Money already saved, recorded as the first contribution.
    startingAmount: optionalMoney("actions.startingInvalid", { allowZero: true }),
    note,
  });

export type GoalInput = z.input<ReturnType<typeof goalSchema>>;

export async function createGoal(ctx: ServiceContext, input: GoalInput & { alreadySavedNote: string }): Promise<ServiceResult> {
  authorize(ctx.subject, "goal.manage");
  const today = todayIn(ctx.timezone);
  const parsed = parseInput(goalSchema(today), input);
  if (!parsed.ok) return parsed;
  const values = parsed.data;

  // Both rows or neither: a goal without its starting money would show the wrong progress.
  await db.transaction(async tx => {
    const [created] = await tx
      .insert(goal)
      .values({
        householdId: ctx.householdId,
        name: values.name,
        note: values.note || null,
        targetAmount: values.targetAmount,
        targetDate: values.targetDate,
        ownerUserId: ctx.user.id,
      })
      .returning({ id: goal.id });
    if (values.startingAmount) {
      await tx.insert(goalContribution).values({
        goalId: created.id,
        amount: values.startingAmount,
        contributedOn: today,
        note: input.alreadySavedNote,
        userId: ctx.user.id,
      });
    }
  });
  await refreshGoalPages(ctx);
  return ok();
}

// Tells every member when a deposit takes a goal to its target (once per goal). Returns true if sent.
async function notifyIfGoalReached(
  tx: Transaction,
  { ctx, goal: found, amount }: { ctx: ServiceContext; goal: { id: string; name: string; targetAmount: number }; amount: number },
) {
  const [{ saved }] = await tx
    .select({ saved: sql`coalesce(sum(${goalContribution.amount}), 0)`.mapWith(Number) })
    .from(goalContribution)
    .where(eq(goalContribution.goalId, found.id));
  if (saved + 0.001 < found.targetAmount || saved - amount + 0.001 >= found.targetAmount) return false;
  return notify(tx, {
    householdId: ctx.householdId,
    userIds: await memberIds(tx, ctx.householdId),
    type: "goal",
    ...goalReachedMessage({
      goalName: found.name,
      saved: Math.round(saved * 100) / 100,
      targetAmount: found.targetAmount,
      currency: ctx.currency,
    }),
    link: "/goals",
    dedupeKey: `goal:${found.id}:reached`,
  });
}

export const contributionSchema = z.object({ amount: money("actions.amountInvalid"), note });

/**
 * Adds money to a goal, or takes it out ("withdraw"), never below zero.
 * On "not enough saved", the field message's `amount` param is what is saved (format it as money).
 */
export async function addContribution(
  ctx: ServiceContext,
  { goalId, direction, ...input }: z.input<typeof contributionSchema> & { goalId: string; direction: "add" | "withdraw" },
): Promise<ServiceResult<{ goalName: string; amount: number }>> {
  authorize(ctx.subject, "goal.manage");
  const parsed = parseInput(contributionSchema, input);
  if (!parsed.ok) return parsed;
  const { amount, note: noteText } = parsed.data;
  if (!UUID_PATTERN.test(goalId)) return notFound("actions.goalGone");
  const sign = direction === "withdraw" ? -1 : 1;

  const result = await db.transaction(async (tx): Promise<ServiceResult<{ goalName: string; amount: number }>> => {
    // Lock the goal so two withdrawals at the same moment can't both pass the balance check.
    const [found] = await tx
      .select({ id: goal.id, name: goal.name, targetAmount: goal.targetAmount, ownerUserId: goal.ownerUserId })
      .from(goal)
      .where(and(eq(goal.id, goalId), eq(goal.householdId, ctx.householdId)))
      .for("update");
    if (!found) return notFound("actions.goalGone");
    // Taking money out needs the goal's attributes (whose it is), so it's checked once it's loaded.
    // A message rather than ForbiddenError: the goal's owner may have changed since the page loaded.
    if (sign < 0 && !can(ctx.subject, "goal.withdraw", { householdId: ctx.householdId, ownerUserId: found.ownerUserId })) {
      return invalid({ amount: { key: "actions.withdrawNotAllowed" } });
    }

    if (sign < 0) {
      const [{ saved }] = await tx
        .select({ saved: sql`coalesce(sum(${goalContribution.amount}), 0)`.mapWith(Number) })
        .from(goalContribution)
        .where(eq(goalContribution.goalId, found.id));
      if (amount > saved + 0.001) return invalid({ amount: { key: "actions.onlySaved", params: { amount: saved } } });
    }

    await tx.insert(goalContribution).values({
      goalId: found.id,
      amount: sign * amount,
      contributedOn: todayIn(ctx.timezone),
      note: noteText || null,
      userId: ctx.user.id,
    });
    if (sign > 0) await notifyIfGoalReached(tx, { ctx, goal: found, amount });
    return ok({ goalName: found.name, amount });
  });

  if (result.ok) {
    await refreshGoalPages(
      ctx,
      liveMessage(sign > 0 ? "goalAdded" : "goalWithdrawn", {
        name: ctx.user.name,
        goal: result.data.goalName,
        amount,
        currency: ctx.currency,
      }),
    );
  }
  return result;
}

export async function setGoalStatus(
  ctx: ServiceContext,
  { goalId, status }: { goalId: string; status: string },
): Promise<ServiceResult<{ name: string; status: (typeof GOAL_STATUSES)[number] }>> {
  authorize(ctx.subject, "goal.manage");
  if (!isOneOf(GOAL_STATUSES, status)) return badRequest("actions.genericError");
  const found = await findGoal(ctx.householdId, goalId);
  if (!found) return notFound("actions.goalGone");

  await db.update(goal).set({ status }).where(eq(goal.id, found.id));
  await refreshGoalPages(ctx);
  return ok({ name: found.name, status });
}

/** Deletes the goal and its contribution history (the foreign key cascades). */
export async function deleteGoal(ctx: ServiceContext, goalId: string): Promise<ServiceResult<{ name: string }>> {
  authorize(ctx.subject, "goal.manage");
  const found = await findGoal(ctx.householdId, goalId);
  if (!found) return notFound("actions.goalGone");
  await db.delete(goal).where(eq(goal.id, found.id));
  await refreshGoalPages(ctx);
  return ok({ name: found.name });
}
