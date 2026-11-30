"use server";

// Server Actions for savings goals and the money put towards them. FormData in, FormState out;
// the work is in lib/services/goals.ts.
import type * as z from "zod";
import { getLocale, getTranslations } from "@/i18n/server";
import { failureState } from "@/lib/action-state";
import { requireHousehold } from "@/lib/dal";
import { formatMoney } from "@/lib/format";
import { field, fields, type FormState } from "@/lib/forms";
import { addContribution, createGoal, deleteGoal, setGoalStatus, type contributionSchema, type GoalInput } from "@/lib/services/goals";

const GOAL_FIELDS = ["name", "targetAmount", "targetDate", "startingAmount", "note"] as const;
const CONTRIBUTION_FIELDS = ["amount", "note"] as const;

export type GoalFormState = FormState<Partial<Record<keyof GoalInput, string>>>;
export type ContributionFormState = FormState<Partial<Record<keyof z.input<typeof contributionSchema>, string>>>;

const STATUS_MESSAGES = { active: "actions.resumed", paused: "actions.paused", completed: "actions.completed" } as const;

export async function addGoalAction(_previousState: GoalFormState, formData: FormData): Promise<GoalFormState> {
  const ctx = await requireHousehold();
  const t = await getTranslations("goals");
  const values = fields(formData, GOAL_FIELDS);
  // The starting money's note is stored in the creator's language, like any note they'd type.
  const result = await createGoal(ctx, { ...values, alreadySavedNote: t("actions.alreadySaved") });
  if (!result.ok) return failureState(t, result, { values });
  return { success: t("actions.added", { name: values.name }), values: {} };
}

/** Adds money to a goal, or takes it out ("withdraw"), never below zero. */
export async function addContributionAction(_previousState: ContributionFormState, formData: FormData): Promise<ContributionFormState> {
  const ctx = await requireHousehold();
  const values = fields(formData, CONTRIBUTION_FIELDS);
  const direction = field(formData, "direction") === "withdraw" ? "withdraw" : "add";
  const [result, t, locale] = await Promise.all([
    addContribution(ctx, { ...values, goalId: field(formData, "goalId"), direction }),
    getTranslations("goals"),
    getLocale(),
  ]);
  const money = (value: number) => formatMoney(value, ctx.currency, locale);
  if (!result.ok) {
    // "You've only saved {amount}": the service gives the number, shown here in the reader's format.
    return failureState(t, result, {
      values,
      formatParams: params => (typeof params.amount === "number" ? { ...params, amount: money(params.amount) } : params),
    });
  }
  const key = direction === "add" ? "actions.moneyAdded" : "actions.moneyTaken";
  return { success: t(key, { amount: money(result.data.amount), name: result.data.goalName }), values: {} };
}

export async function setGoalStatusAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const input = { goalId: field(formData, "goalId"), status: field(formData, "status") };
  const [result, t] = await Promise.all([setGoalStatus(ctx, input), getTranslations("goals")]);
  if (!result.ok) return failureState(t, result);
  return { success: t(STATUS_MESSAGES[result.data.status], { name: result.data.name }) };
}

/** Deletes the goal and its contribution history. */
export async function deleteGoalAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([deleteGoal(ctx, field(formData, "goalId")), getTranslations("goals")]);
  return result.ok ? { success: t("actions.deleted", { name: result.data.name }) } : failureState(t, result);
}
