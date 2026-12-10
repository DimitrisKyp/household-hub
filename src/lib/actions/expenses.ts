"use server";

// Server Actions for day-to-day expenses: FormData in, FormState out. Checks, queries and side
// effects are in lib/services/expenses.ts; this file only adapts the form and translates.
import { getLocale, getTranslations } from "@/i18n/server";
import { failureState } from "@/lib/action-state";
import { requireHousehold } from "@/lib/dal";
import { formatMoney } from "@/lib/format";
import { field, fields, type FormState } from "@/lib/forms";
import { createExpense, deleteExpense, updateExpense, type ExpenseInput } from "@/lib/services/expenses";

const EXPENSE_FIELDS = ["title", "amount", "categoryId", "paidByUserId", "spentOn"] as const;

/** The add-expense form's state. Its field names come from the service's schema, so they can't drift apart. */
export type ExpenseFormState = FormState<Partial<Record<keyof ExpenseInput, string>>>;

export async function addExpenseAction(_previousState: ExpenseFormState, formData: FormData): Promise<ExpenseFormState> {
  const ctx = await requireHousehold();
  const values = fields(formData, EXPENSE_FIELDS);
  const [result, t] = await Promise.all([createExpense(ctx, values), getTranslations("dashboard")]);
  if (!result.ok) return failureState(t, result, { values });

  const { name, amount } = result.data;
  // Keep category, payer and date for the next entry (people often log several at once).
  return {
    success: t("actions.added", { title: name, amount: formatMoney(amount, ctx.currency, await getLocale()) }),
    values: { categoryId: values.categoryId, paidByUserId: values.paidByUserId, spentOn: values.spentOn },
  };
}

export async function deleteExpenseAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([deleteExpense(ctx, field(formData, "expenseId")), getTranslations("dashboard")]);
  return result.ok ? { success: t("actions.deleted") } : failureState(t, result);
}

export async function updateExpenseAction(_previousState: ExpenseFormState, formData: FormData): Promise<ExpenseFormState> {
  const ctx = await requireHousehold();
  const values = fields(formData, EXPENSE_FIELDS);
  const [result, t] = await Promise.all([updateExpense(ctx, field(formData, "expenseId"), values), getTranslations("dashboard")]);
  if (!result.ok) return failureState(t, result, { values });
  const { name, amount } = result.data;
  return { success: t("actions.updated", { title: name, amount: formatMoney(amount, ctx.currency, await getLocale()) }), values };
}
