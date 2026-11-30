"use server";

// Server Actions for reminders: a bill's due date and reminder, marking it paid (optionally logging
// the expense), and household tasks. FormData in, FormState out; the work is in lib/services/reminders.ts.
import type * as z from "zod";
import { getLocale, getTranslations } from "@/i18n/server";
import { failureState } from "@/lib/action-state";
import { requireHousehold } from "@/lib/dal";
import { formatDay } from "@/lib/format";
import { field, fields, type FormState } from "@/lib/forms";
import {
  createTask,
  deleteTask,
  markBillPaid,
  saveBillReminder,
  setTaskDone,
  type billReminderSchema,
  type taskSchema,
} from "@/lib/services/reminders";

const BILL_REMINDER_FIELDS = ["dueOn", "remindDaysBefore", "payerUserId"] as const;
const TASK_FIELDS = ["title", "kind", "amount", "dueOn", "repeat", "remindDaysBefore", "assigneeUserId"] as const;

export type BillReminderFormState = FormState<Partial<Record<keyof z.input<typeof billReminderSchema>, string>>>;
export type TaskFormState = FormState<Partial<Record<keyof z.input<typeof taskSchema>, string>>>;

const reminderMessages = () => getTranslations("reminders");

// ── Bills ────────────────────────────────────────────────────────────────────

/** Sets (or, with remove=true, removes) a bill's reminder: next due date, days before, who pays. */
export async function saveBillReminderAction(_previousState: BillReminderFormState, formData: FormData): Promise<BillReminderFormState> {
  const ctx = await requireHousehold();
  const values = fields(formData, BILL_REMINDER_FIELDS);
  const input = { ...values, itemId: field(formData, "itemId"), remove: field(formData, "remove") === "true" };
  const [result, t] = await Promise.all([saveBillReminder(ctx, input), reminderMessages()]);
  if (!result.ok) return failureState(t, result, { values });
  return { success: result.data.removed ? t("success.reminderRemoved") : t("success.reminderSaved", { title: result.data.title }) };
}

/** Marks the bill's next due date as paid; with logExpense, also adds it as today's expense. */
export async function markBillPaidAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const input = {
    itemId: field(formData, "itemId"),
    shownDueDate: field(formData, "dueDate"),
    logExpense: field(formData, "logExpense") === "on",
  };
  const [result, t] = await Promise.all([markBillPaid(ctx, input), reminderMessages()]);
  if (!result.ok) return failureState(t, result);
  const { title, logged } = result.data;
  return { success: logged ? t("success.paidAndLogged", { title }) : t("success.paid", { title }) };
}

// ── Tasks ────────────────────────────────────────────────────────────────────

export async function addTaskAction(_previousState: TaskFormState, formData: FormData): Promise<TaskFormState> {
  const ctx = await requireHousehold();
  const values = fields(formData, TASK_FIELDS);
  const [result, t] = await Promise.all([createTask(ctx, values), reminderMessages()]);
  if (!result.ok) return failureState(t, result, { values });
  // Keep the type, reminder choice and person for the next one; clear the rest.
  return {
    success: t("success.taskAdded", { title: values.title }),
    values: { kind: values.kind, remindDaysBefore: values.remindDaysBefore, assigneeUserId: values.assigneeUserId },
  };
}

/** done=true finishes a task, done=false puts it back on the list. */
export async function setTaskDoneAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const done = field(formData, "done") === "true";
  const input = { taskId: field(formData, "taskId"), done, shownDueDate: field(formData, "dueDate") };
  const [result, t] = await Promise.all([setTaskDone(ctx, input), reminderMessages()]);
  if (!result.ok) return failureState(t, result);
  const { title, nextDueOn } = result.data;
  if (nextDueOn) return { success: t("success.taskRepeats", { title, date: formatDay(nextDueOn, await getLocale()) }) };
  return { success: done ? t("success.taskDone", { title }) : t("success.taskReopened", { title }) };
}

export async function deleteTaskAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([deleteTask(ctx, field(formData, "taskId")), reminderMessages()]);
  return result.ok ? { success: t("success.taskDeleted") } : failureState(t, result);
}
