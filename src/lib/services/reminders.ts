// Reminders: bills to pay (recurring bills with a due date) and tasks to do. The queries behind
// the Reminders page and the dashboard, the changes made there, and the daily job
// (/api/cron/reminders) that sends the alerts: an in-app notification for each, then one email per
// person with what they got. Date logic lives in lib/reminders.ts. Messages are in "reminders".
// The daily job works through households, and sends emails, one at a time on purpose: it stays
// gentle on the database and the mail server.
/* eslint-disable no-await-in-loop */
import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, like, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { db } from "@/db";
import { category, expense, household, notification, recurringItem, task, user, userPreference, type MemberRole } from "@/db/schema";
import { sendRemindersEmail } from "@/lib/email";
import { todayIn } from "@/lib/format";
import { UUID_PATTERN } from "@/lib/forms";
import { announce, liveMessage, publish, type LiveKind, type LiveMessage } from "@/lib/live";
import { reminderMessage, renderNotification } from "@/lib/notification-messages";
import { authorize, can } from "@/lib/policy";
import {
  alertStage,
  byDueDate,
  daysBetween,
  dueStatus,
  nextDueDate,
  nextRepeatDate,
  reminderDedupeKey,
  reminderDedupePrefix,
  REMIND_DAY_CHOICES,
  TASK_KINDS,
  TASK_REPEATS,
  type AlertStage,
  type DueInfo,
} from "@/lib/reminders";
import { isoDate, oneOf, optionalIsoDate, optionalMoney, optionalOneOf, text } from "@/lib/validation";
import { allFieldErrors, invalid, notFound, ok, parseInput, type ServiceContext, type ServiceResult } from "@/lib/services/core";
import { findMemberRole } from "@/lib/services/members";
import { checkBudgetAlert, memberIds, notifyUsers } from "@/lib/services/notifications";

/** What a reminder is about: a recurring bill or a task. */
export type ReminderKind = "bill" | "task";

/** A reminder notification as built by reminderMessage (title, body and data). */
type ReminderNotice = ReturnType<typeof reminderMessage>;

/** Recently finished tasks shown under the open ones. */
const DONE_TASKS_SHOWN = 10;

/** Active recurring bills with their reminder settings and next due date (null = no reminder). */
export async function listBillReminders(ctx: ServiceContext, today: string) {
  authorize(ctx.subject, "household.read");
  const rows = await db
    .select({
      id: recurringItem.id,
      title: recurringItem.title,
      amount: recurringItem.amount,
      frequency: recurringItem.frequency,
      categoryId: recurringItem.categoryId,
      categoryName: category.name,
      payerUserId: recurringItem.memberUserId,
      payerName: user.name,
      dueOn: recurringItem.dueOn,
      paidThrough: recurringItem.paidThrough,
      remindDaysBefore: recurringItem.remindDaysBefore,
    })
    .from(recurringItem)
    .leftJoin(category, eq(category.id, recurringItem.categoryId))
    .leftJoin(user, eq(user.id, recurringItem.memberUserId))
    .where(and(eq(recurringItem.householdId, ctx.householdId), eq(recurringItem.type, "expense"), eq(recurringItem.isActive, true)))
    .orderBy(asc(recurringItem.title));
  return rows
    .map(row => {
      const dueDate = nextDueDate(row);
      return { ...row, dueDate, ...(dueDate ? dueStatus(dueDate, today, row.remindDaysBefore) : { status: null, days: null }) };
    })
    .sort(byDueDate);
}

const assignee = alias(user, "assignee");
const doneBy = alias(user, "done_by");
const taskColumns = {
  id: task.id,
  title: task.title,
  kind: task.kind,
  amount: task.amount,
  repeat: task.repeat,
  dueDate: task.dueOn,
  remindDaysBefore: task.remindDaysBefore,
  assigneeUserId: task.assigneeUserId,
  assigneeName: assignee.name,
  doneAt: task.doneAt,
  doneByName: doneBy.name,
};

/** Open tasks (by due date, undated last) and the latest finished ones. */
export async function listTasks(ctx: ServiceContext, today: string) {
  authorize(ctx.subject, "household.read");
  const { householdId } = ctx;
  const base = () =>
    db
      .select(taskColumns)
      .from(task)
      .leftJoin(assignee, eq(assignee.id, task.assigneeUserId))
      .leftJoin(doneBy, eq(doneBy.id, task.doneByUserId));
  const [open, done] = await Promise.all([
    base()
      .where(and(eq(task.householdId, householdId), isNull(task.doneAt)))
      .orderBy(asc(task.createdAt)),
    base()
      .where(and(eq(task.householdId, householdId), isNotNull(task.doneAt)))
      .orderBy(desc(task.doneAt))
      .limit(DONE_TASKS_SHOWN),
  ]);
  const withStatus = (row: (typeof open)[number]) => ({
    ...row,
    ...(row.dueDate ? dueStatus(row.dueDate, today, row.remindDaysBefore) : { status: null, days: null }),
  });
  return { open: open.map(withStatus).sort(byDueDate), done };
}

/**
 * For the dashboard: bills and tasks that are overdue or due within UPCOMING_DAYS (or their
 * reminder window), soonest first. Items: { kind, id, title, dueDate, status, days, amount? }.
 */
export async function upcomingReminders(ctx: ServiceContext, today: string, { limit = 4 }: { limit?: number } = {}) {
  const [bills, tasks] = await Promise.all([listBillReminders(ctx, today), listTasks(ctx, today)]);
  const soon = (item: DueInfo) => item.dueDate && item.status !== "later";
  return [
    // `kind` last: a task row has its own `kind` column ("vehicle"...), which must not replace "task".
    ...bills.filter(soon).map(item => ({ ...item, kind: "bill" as const })),
    ...tasks.open.filter(soon).map(item => ({ ...item, kind: "task" as const })),
  ]
    .sort(byDueDate)
    .slice(0, limit);
}

/**
 * Marks a bill's or task's alerts for one due date as read for everyone, once it's paid or done,
 * so nobody is left with a stale "due today". Updates the unread badges of the people affected.
 */
export async function clearReminderAlerts(householdId: string, kind: ReminderKind, id: string, dueDate: string | null) {
  if (!dueDate) return;
  const cleared = await db
    .update(notification)
    .set({ readAt: sql`now()` })
    .where(
      and(
        eq(notification.householdId, householdId),
        isNull(notification.readAt),
        like(notification.dedupeKey, `${reminderDedupePrefix(kind, id, dueDate)}%`),
      ),
    )
    .returning({ userId: notification.userId });
  if (cleared.length) await publish({ householdId, kind: "notifications", userIds: [...new Set(cleared.map(row => row.userId))] });
}

// ── The daily job ────────────────────────────────────────────────────────────

/** Who gets a reminder: the person it's for, or else everyone who can act on it (owner and editors). */
async function recipientsFor(householdId: string, userId: string | null, cache: Map<string, { all: string[]; editors: string[] }>) {
  let members = cache.get(householdId);
  if (!members) {
    const [all, editors] = await Promise.all([memberIds(db, householdId), memberIds(db, householdId, { roles: ["owner", "editor"] })]);
    members = { all, editors };
    cache.set(householdId, members);
  }
  const { all, editors } = members;
  // Only if they're still a member: the row may still point at someone who left.
  return userId && all.includes(userId) ? [userId] : editors;
}

/**
 * A system job, not a user's request: it runs for every household (called only by /api/cron/reminders,
 * which checks CRON_SECRET), so there is no subject and no policy check here.
 *
 * Sends the reminders owed today in every household (each in its own timezone): an in-app
 * notification per bill or task and stage, never twice (dedupe keys), then one email per person
 * listing the new ones. Safe to run more than once a day. Returns counts for the log.
 */
export async function runDueReminders() {
  const households = await db.select({ id: household.id, timezone: household.timezone, currency: household.currency }).from(household);
  const editorsCache = new Map<string, { all: string[]; editors: string[] }>();
  /** userId → the reminder notifications sent to them now, for the emails. */
  const sentTo = new Map<string, ReminderNotice[]>();
  let notifications = 0;

  const send = async ({
    householdId,
    userId,
    kind,
    id,
    dueDate,
    stage,
    message,
  }: {
    householdId: string;
    userId: string | null;
    kind: ReminderKind;
    id: string;
    dueDate: string;
    stage: AlertStage;
    message: ReminderNotice;
  }) => {
    const userIds = await recipientsFor(householdId, userId, editorsCache);
    const recipients = await notifyUsers(db, {
      householdId,
      userIds,
      type: "reminder",
      ...message,
      link: "/reminders",
      dedupeKey: reminderDedupeKey(kind, id, dueDate, stage),
    });
    notifications += recipients.length;
    for (const recipient of recipients) {
      let list = sentTo.get(recipient);
      if (!list) {
        list = [];
        sentTo.set(recipient, list);
      }
      list.push(message);
    }
  };

  for (const home of households) {
    const today = todayIn(home.timezone);

    const bills = await db
      .select({
        id: recurringItem.id,
        title: recurringItem.title,
        amount: recurringItem.amount,
        frequency: recurringItem.frequency,
        dueOn: recurringItem.dueOn,
        paidThrough: recurringItem.paidThrough,
        remindDaysBefore: recurringItem.remindDaysBefore,
        payerUserId: recurringItem.memberUserId,
      })
      .from(recurringItem)
      .where(
        and(
          eq(recurringItem.householdId, home.id),
          eq(recurringItem.type, "expense"),
          eq(recurringItem.isActive, true),
          isNotNull(recurringItem.dueOn),
        ),
      );
    for (const bill of bills) {
      const dueDate = nextDueDate(bill);
      if (!dueDate) continue;
      const stage = alertStage(dueDate, today, bill.remindDaysBefore);
      if (!stage) continue;
      const days = daysBetween(today, dueDate);
      const message = reminderMessage({
        item: "bill",
        title: bill.title,
        dueDate,
        stage,
        days,
        overdue: days < 0,
        amount: bill.amount,
        currency: home.currency,
      });
      await send({ householdId: home.id, userId: bill.payerUserId, kind: "bill", id: bill.id, dueDate, stage, message });
    }

    const tasks = await db
      .select({
        id: task.id,
        title: task.title,
        amount: task.amount,
        dueOn: task.dueOn,
        remindDaysBefore: task.remindDaysBefore,
        assigneeUserId: task.assigneeUserId,
      })
      .from(task)
      .where(and(eq(task.householdId, home.id), isNull(task.doneAt), isNotNull(task.dueOn)));
    for (const item of tasks) {
      // The query only returns tasks with a due date, but the column type still allows null.
      if (!item.dueOn) continue;
      const stage = alertStage(item.dueOn, today, item.remindDaysBefore);
      if (!stage) continue;
      const days = daysBetween(today, item.dueOn);
      // A task with an amount is a bill to pay: the alert says how much.
      const message = reminderMessage({
        item: item.amount ? "bill" : "task",
        title: item.title,
        dueDate: item.dueOn,
        stage,
        days,
        overdue: days < 0,
        amount: item.amount,
        currency: home.currency,
      });
      await send({ householdId: home.id, userId: item.assigneeUserId, kind: "task", id: item.id, dueDate: item.dueOn, stage, message });
    }
  }

  const emails = await emailReminders(sentTo);
  return { households: households.length, notifications, ...emails };
}

/** One email per person with the reminders they just got, in their language. A failed email doesn't stop the others. */
async function emailReminders(sentTo: Map<string, ReminderNotice[]>) {
  if (!sentTo.size) return { emails: 0, emailErrors: 0 };
  const people = await db
    .select({ id: user.id, email: user.email, name: user.name, locale: userPreference.locale })
    .from(user)
    .leftJoin(userPreference, eq(userPreference.userId, user.id))
    .where(inArray(user.id, [...sentTo.keys()]));
  let emails = 0;
  let emailErrors = 0;
  for (const person of people) {
    const locale = person.locale ?? "en";
    const reminders = (sentTo.get(person.id) ?? []).map(message => renderNotification(message, locale));
    try {
      await sendRemindersEmail({ to: person.email, name: person.name, reminders, locale });
      emails += 1;
    } catch (error) {
      emailErrors += 1;
      console.error("Reminder email failed", { userId: person.id, error });
    }
  }
  return { emails, emailErrors };
}

// ── Changes ──────────────────────────────────────────────────────────────────

export const MAX_TASK_TITLE_LENGTH = 120;

async function refreshReminderPages(ctx: ServiceContext, message: LiveMessage | null = null, kind: LiveKind = "reminders") {
  revalidatePath("/reminders");
  revalidatePath("/");
  await announce(ctx, kind, message ?? liveMessage("remindersUpdated", { name: ctx.user.name }));
}

/**
 * Who a task or bill can be given to: "" = nobody (null); otherwise a member the policy allows
 * ("task.assignTo": owners and editors, who can act on it). undefined = not allowed.
 */
async function allowedAssignee(ctx: ServiceContext, userId: string): Promise<string | null | undefined> {
  if (!userId) return null;
  const role: MemberRole | null = await findMemberRole(ctx.householdId, userId);
  return role && can(ctx.subject, "task.assignTo", { householdId: ctx.householdId, role }) ? userId : undefined;
}

const remindDays = (error: string) => z.coerce.number<string>().refine(days => REMIND_DAY_CHOICES.includes(days), { error });

// ── Bills ────────────────────────────────────────────────────────────────────

async function findBill(householdId: string, itemId: string) {
  if (!UUID_PATTERN.test(itemId)) return null;
  const [row] = await db
    .select()
    .from(recurringItem)
    .where(and(eq(recurringItem.id, itemId), eq(recurringItem.householdId, householdId), eq(recurringItem.type, "expense")));
  return row ?? null;
}

export const billReminderSchema = z.object({
  dueOn: isoDate("errors.dueDate"),
  remindDaysBefore: remindDays("errors.remindDays"),
  payerUserId: z.string(),
});

/** Sets (or, with remove, takes off) a bill's reminder: next due date, days before, who pays. */
export async function saveBillReminder(
  ctx: ServiceContext,
  { itemId, remove, ...input }: z.input<typeof billReminderSchema> & { itemId: string; remove: boolean },
): Promise<ServiceResult<{ title: string; removed: boolean }>> {
  authorize(ctx.subject, "bill.manage");
  const bill = await findBill(ctx.householdId, itemId);
  if (!bill) return notFound("errors.billGone");

  if (remove) {
    await db.update(recurringItem).set({ dueOn: null, paidThrough: null }).where(eq(recurringItem.id, bill.id));
    await refreshReminderPages(ctx);
    return ok({ title: bill.title, removed: true });
  }

  const parsed = parseInput(billReminderSchema, input);
  const payerUserId = await allowedAssignee(ctx, input.payerUserId);
  const failed = allFieldErrors(parsed, payerUserId === undefined ? { payerUserId: { key: "errors.chooseMember" } } : {});
  // `failed` covers both other checks; repeating them lets TypeScript narrow the types.
  if (failed || !parsed.ok || payerUserId === undefined) return failed ?? invalid({});

  // A new next due date starts the schedule again from there.
  await db
    .update(recurringItem)
    .set({ dueOn: parsed.data.dueOn, paidThrough: null, remindDaysBefore: parsed.data.remindDaysBefore, memberUserId: payerUserId })
    .where(eq(recurringItem.id, bill.id));
  await refreshReminderPages(ctx);
  return ok({ title: bill.title, removed: false });
}

/**
 * Marks the bill's next due date as paid; with logExpense, also adds it as today's expense (both or
 * neither, in one transaction). `shownDueDate` is the date the page showed: if someone else just
 * paid it, this doesn't skip ahead and pay the next one too.
 */
export async function markBillPaid(
  ctx: ServiceContext,
  { itemId, shownDueDate, logExpense }: { itemId: string; shownDueDate: string; logExpense: boolean },
): Promise<ServiceResult<{ title: string; logged: boolean }>> {
  authorize(ctx.subject, "bill.manage");
  const bill = await findBill(ctx.householdId, itemId);
  if (!bill) return notFound("errors.billGone");
  const dueDate = nextDueDate(bill);
  if (!dueDate) return notFound("errors.noReminder");
  if (shownDueDate && shownDueDate !== dueDate) return notFound("errors.alreadyPaid");

  const today = todayIn(ctx.timezone);
  // The category to log the expense under; null when not logging (or the bill has no category).
  const logCategoryId = logExpense ? bill.categoryId : null;
  await db.transaction(async tx => {
    await tx.update(recurringItem).set({ paidThrough: dueDate }).where(eq(recurringItem.id, bill.id));
    if (logCategoryId) {
      await tx.insert(expense).values({
        householdId: ctx.householdId,
        categoryId: logCategoryId,
        title: bill.title,
        amount: bill.amount,
        spentOn: today,
        paidByUserId: bill.memberUserId ?? ctx.user.id,
        createdByUserId: ctx.user.id,
      });
    }
  });
  await clearReminderAlerts(ctx.householdId, "bill", bill.id, dueDate);
  if (logCategoryId) {
    try {
      await checkBudgetAlert({ householdId: ctx.householdId, categoryId: logCategoryId, spentOn: today, today, currency: ctx.currency });
    } catch (error) {
      console.error("Budget alert check failed", error);
    }
    revalidatePath("/transactions");
  }
  await refreshReminderPages(
    ctx,
    liveMessage("billPaid", { name: ctx.user.name, title: bill.title }),
    logCategoryId ? "expenses" : "reminders",
  );
  return ok({ title: bill.title, logged: Boolean(logCategoryId) });
}

// ── Tasks ────────────────────────────────────────────────────────────────────

export const taskSchema = z
  .object({
    title: text({ max: MAX_TASK_TITLE_LENGTH, required: "errors.taskTitle", tooLong: "errors.titleTooLong" }),
    kind: z
      .string()
      .transform(kind => kind || "other")
      .pipe(oneOf(TASK_KINDS, "errors.chooseKind")),
    // Optional: with an amount it's a bill to pay, without one just a reminder.
    amount: optionalMoney("errors.amount"),
    dueOn: optionalIsoDate("errors.dueDate"),
    repeat: optionalOneOf(TASK_REPEATS, "errors.chooseRepeat"),
    remindDaysBefore: z
      .string()
      .transform(days => days || "1")
      .pipe(remindDays("errors.remindDays")),
    assigneeUserId: z.string(),
  })
  // A repeating task needs a first due date to count from (a rule across two fields).
  .refine(item => !item.repeat || item.dueOn, { error: "errors.repeatNeedsDate", path: ["dueOn"] });

export async function createTask(ctx: ServiceContext, input: z.input<typeof taskSchema>): Promise<ServiceResult> {
  authorize(ctx.subject, "task.manage");
  const parsed = parseInput(taskSchema, input);
  const assigneeUserId = await allowedAssignee(ctx, input.assigneeUserId);
  const failed = allFieldErrors(parsed, assigneeUserId === undefined ? { assigneeUserId: { key: "errors.chooseMember" } } : {});
  // `failed` covers both other checks; repeating them lets TypeScript narrow the types.
  if (failed || !parsed.ok || assigneeUserId === undefined) return failed ?? invalid({});

  const { title, kind, amount, dueOn, repeat, remindDaysBefore } = parsed.data;
  await db.insert(task).values({
    householdId: ctx.householdId,
    title,
    kind,
    amount,
    dueOn,
    repeat,
    remindDaysBefore,
    assigneeUserId,
    createdByUserId: ctx.user.id,
  });
  await refreshReminderPages(ctx);
  return ok();
}

async function findTask(householdId: string, taskId: string) {
  if (!UUID_PATTERN.test(taskId)) return null;
  const [row] = await db
    .select()
    .from(task)
    .where(and(eq(task.id, taskId), eq(task.householdId, householdId)));
  return row ?? null;
}

/**
 * done=true finishes a task, done=false puts it back on the list. A repeating task stays on the
 * list: done moves it on to its next due date (`nextDueOn` in the result).
 * Doing it twice (two people at once) isn't an error: the second one just changes nothing.
 */
export async function setTaskDone(
  ctx: ServiceContext,
  { taskId, done, shownDueDate }: { taskId: string; done: boolean; shownDueDate: string },
): Promise<ServiceResult<{ title: string; nextDueOn: string | null }>> {
  authorize(ctx.subject, "task.manage");
  const found = await findTask(ctx.householdId, taskId);
  if (!found) return notFound("errors.taskGone");
  const doneMessage = liveMessage("taskDone", { name: ctx.user.name, title: found.title });

  if (done && found.repeat && found.dueOn) {
    // The page showed another due date: someone else just did this one.
    if (shownDueDate && shownDueDate !== found.dueOn) return ok({ title: found.title, nextDueOn: null });
    const next = nextRepeatDate(found.dueOn, found.repeat, todayIn(ctx.timezone));
    // Only moves it if nobody else did in the meantime (the WHERE re-checks the old due date).
    const moved = await db
      .update(task)
      .set({ dueOn: next })
      .where(and(eq(task.id, found.id), eq(task.dueOn, found.dueOn)))
      .returning({ id: task.id });
    if (moved.length) {
      await clearReminderAlerts(ctx.householdId, "task", found.id, found.dueOn);
      await refreshReminderPages(ctx, doneMessage);
    }
    return ok({ title: found.title, nextDueOn: next });
  }

  const updated = await db
    .update(task)
    .set(done ? { doneAt: new Date(), doneByUserId: ctx.user.id } : { doneAt: null, doneByUserId: null })
    .where(and(eq(task.id, found.id), done ? isNull(task.doneAt) : isNotNull(task.doneAt)))
    .returning({ id: task.id });
  if (updated.length) {
    if (done) await clearReminderAlerts(ctx.householdId, "task", found.id, found.dueOn);
    await refreshReminderPages(ctx, done ? doneMessage : null);
  }
  return ok({ title: found.title, nextDueOn: null });
}

export async function deleteTask(ctx: ServiceContext, taskId: string): Promise<ServiceResult> {
  authorize(ctx.subject, "task.manage");
  const found = await findTask(ctx.householdId, taskId);
  if (!found) return notFound("errors.taskGone");
  await db.delete(task).where(eq(task.id, found.id));
  await clearReminderAlerts(ctx.householdId, "task", found.id, found.dueOn);
  await refreshReminderPages(ctx);
  return ok();
}
