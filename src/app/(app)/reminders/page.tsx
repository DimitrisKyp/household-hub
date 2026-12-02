import type { Metadata } from "next";
import Link from "next/link";
import Panel from "@/components/Panel";
import ReminderCalendar, { type CalendarDay, type CalendarEntry } from "@/components/Reminders/ReminderCalendar";
import TaskPanel, { AddTaskForm } from "@/components/Reminders/TaskPanel";
import { buttonClasses } from "@/components/ui/Button";
import Messages from "@/i18n/MessagesProvider";
import { getLocale, getTranslations } from "@/i18n/server";
import { requireHousehold } from "@/lib/dal";
import { datesBetween, monthBounds, monthGrid, monthOf, parseMonth, shiftMonth } from "@/lib/calendar";
import { formatDay, formatMoney, formatMonth, formatWeekday, todayIn } from "@/lib/format";
import type { TaskKind } from "@/db/schema";
import type { Translator } from "@/i18n/translate";
import { isOneOf } from "@/lib/forms";
import { can } from "@/lib/policy";
import { reminderBadge, TASK_KINDS } from "@/lib/reminders";
import { listAssignableMembers } from "@/lib/services/members";
import { listBillReminders, listTasks } from "@/lib/services/reminders";

export async function generateMetadata(): Promise<Metadata> {
  const [t, common] = await Promise.all([getTranslations("reminders"), getTranslations("common")]);
  return { title: common("pageTitle", { page: t("metaTitle") }) };
}

const VIEWS = ["list", "calendar"] as const;
type View = (typeof VIEWS)[number];

/**
 * Everything the page shows lives in the URL (?kind=bills&view=calendar&month=2027-01): links
 * keep working after a refresh, can be shared, and Back goes to the previous month or view.
 */
type PageState = { kind: TaskKind | null; view: View; month: string };

function remindersHref({ kind, view, month }: PageState, thisMonth: string) {
  const params = new URLSearchParams();
  if (kind) params.set("kind", kind);
  if (view === "calendar") params.set("view", "calendar");
  // The month only matters in the calendar, and this month is the default.
  if (view === "calendar" && month !== thisMonth) params.set("month", month);
  const query = params.toString();
  return query ? `/reminders?${query}` : "/reminders";
}

const FILTERS: (TaskKind | null)[] = [null, ...TASK_KINDS];

const chipClasses = (current: boolean) =>
  `rounded-full border px-3 py-1.5 text-xs font-medium transition ${
    current ? "border-cyan-400/50 bg-cyan-400/10 text-cyan-200" : "border-line text-slate-300 hover:border-white/30 hover:text-white"
  }`;

/** Filter chips: All, then each kind of task. "Bills" also shows the bill reminders. */
function ReminderFilters({ state, thisMonth, t }: { state: PageState; thisMonth: string; t: Translator }) {
  return (
    <nav aria-label={t("filters.label")} className="flex flex-wrap gap-2">
      {FILTERS.map(kind => {
        const current = kind === state.kind;
        return (
          <Link
            key={kind ?? "all"}
            href={remindersHref({ ...state, kind }, thisMonth)}
            aria-current={current ? "page" : undefined}
            className={chipClasses(current)}
          >
            {kind ? t(`kinds.${kind}`) : t("filters.all")}
          </Link>
        );
      })}
    </nav>
  );
}

/** List / Calendar. Links, not buttons: each view has its own address. */
function ViewToggle({ state, thisMonth, t }: { state: PageState; thisMonth: string; t: Translator }) {
  return (
    <nav aria-label={t("view.label")} className="border-line flex shrink-0 gap-1 rounded-full border p-1">
      {VIEWS.map(view => {
        const current = view === state.view;
        return (
          <Link
            key={view}
            href={remindersHref({ ...state, view }, thisMonth)}
            aria-current={current ? "page" : undefined}
            className={`rounded-full px-3 py-1 text-xs font-medium transition ${
              current ? "bg-cyan-400/15 text-cyan-200" : "text-slate-300 hover:text-white"
            }`}
          >
            {t(`view.${view}`)}
          </Link>
        );
      })}
    </nav>
  );
}

export default async function RemindersPage({ searchParams }: PageProps<"/reminders">) {
  const params = await searchParams;
  const filter = isOneOf(TASK_KINDS, params.kind) ? params.kind : null;
  const view: View = params.view === "calendar" ? "calendar" : "list";
  const showBills = !filter || filter === "bills";
  const ctx = await requireHousehold();
  const { currency, timezone } = ctx;
  const canEdit = can(ctx.subject, "task.manage");
  const today = todayIn(timezone);
  const thisMonth = monthOf(today);
  const state: PageState = { kind: filter, view, month: parseMonth(params.month, thisMonth) };
  const [locale, t, budget] = await Promise.all([getLocale(), getTranslations("reminders"), getTranslations("budget")]);
  const day = (date: string) => formatDay(date, locale);

  const [bills, tasks, members] = await Promise.all([
    listBillReminders(ctx, today),
    listTasks(ctx, today),
    canEdit ? listAssignableMembers(ctx) : [],
  ]);

  // Labels are built here, in the household's currency and the reader's language.
  const billRows = bills.map(item => ({
    type: "bill" as const,
    id: item.id,
    title: item.title,
    amountLabel: formatMoney(item.amount, currency, locale),
    detail: [budget(`recurring.frequencies.${item.frequency}`), item.categoryName].filter(Boolean).join(" · "),
    dueDate: item.dueDate,
    dueLabel: item.dueDate ? t("bills.nextDue", { date: day(item.dueDate) }) : null,
    badge: reminderBadge(item, t, day),
    payerUserId: item.payerUserId ?? "",
    payerLabel: item.dueDate && item.payerName ? t("bills.paysLabel", { name: item.payerName }) : null,
    remindDaysBefore: item.remindDaysBefore,
    canLog: Boolean(item.categoryId),
  }));
  // "Bills" shows the recurring bills and the tasks with an amount or of that type.
  const matches = (item: { kind: TaskKind; amount: number | null }) =>
    !filter || item.kind === filter || (filter === "bills" && item.amount);
  const openTasks = tasks.open.filter(matches);
  const taskRows = openTasks.map(item => ({
    type: "task" as const,
    id: item.id,
    title: item.title,
    dueDate: item.dueDate,
    kindLabel: t(`kinds.${item.kind}`),
    amountLabel: item.amount ? formatMoney(item.amount, currency, locale) : null,
    badge: reminderBadge(item, t, day),
    detail: [item.repeat ? t(`repeats.${item.repeat}`) : null, item.assigneeName ?? t("everyone")].filter(Boolean).join(" · "),
  }));
  // One list, soonest first; a bill without a reminder (no date) goes last.
  const listRows = [...(showBills ? billRows : []), ...taskRows].sort((x, y) => {
    if (x.dueDate && y.dueDate) return x.dueDate.localeCompare(y.dueDate);
    if (x.dueDate) return -1;
    return y.dueDate ? 1 : 0;
  });
  const doneTasks = tasks.done.filter(matches).map(item => ({
    id: item.id,
    title: item.title,
    detail: item.doneByName ? t("tasks.doneBy", { name: item.doneByName }) : null,
  }));

  const addForm = canEdit ? (
    <Panel title={t("tasks.newTitle")} subtitle={t("tasks.subtitle")} className="lg:sticky lg:top-0">
      <AddTaskForm members={members} today={today} />
    </Panel>
  ) : null;

  return (
    <Messages namespaces={["reminders"]}>
      <div className="h-full overflow-y-auto px-3 py-3 text-white md:px-6">
        <main className="mx-auto flex w-full flex-col gap-4">
          <section className="border-line rounded-2xl border bg-white/5 p-4 shadow-2xl shadow-black/20 backdrop-blur md:p-5">
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="text-base font-semibold tracking-[0.35em] text-cyan-300 uppercase">{t("eyebrow")}</p>
                <h1 className="mt-3 text-2xl font-semibold tracking-tight md:text-4xl">{t("heading")}</h1>
                <p className="mt-4 max-w-3xl text-sm leading-6 text-slate-300 sm:text-base">{canEdit ? t("introEdit") : t("introView")}</p>
              </div>
              <Link href="/" className={buttonClasses({ variant: "secondary", size: "pill", className: "w-fit shrink-0" })}>
                {t("backToDashboard")}
              </Link>
            </div>
          </section>

          {/*
            What's there comes first (the list or the calendar), then the form for a new one: side by
            side on wide screens, the same in both views.
          */}
          <div
            className={`grid items-start gap-4 ${
              canEdit ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]" : ""
            }`}
          >
            <div className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <ReminderFilters state={state} thisMonth={thisMonth} t={t} />
                <ViewToggle state={state} thisMonth={thisMonth} t={t} />
              </div>
              {view === "calendar" ? (
                <Panel title={t("calendar.title")} subtitle={t("calendar.subtitle")}>
                  <ReminderCalendar
                    {...calendarProps({
                      month: state.month,
                      today,
                      locale,
                      // A bill's dates count on from its first due date (dueOn), but only from the
                      // next unpaid one (dueDate): earlier ones are paid.
                      series: [
                        ...(showBills ? bills : []).flatMap(bill =>
                          bill.dueOn && bill.dueDate
                            ? [
                                {
                                  type: "bill" as const,
                                  id: bill.id,
                                  title: bill.title,
                                  detail: formatMoney(bill.amount, currency, locale),
                                  firstDue: bill.dueOn,
                                  from: bill.dueDate,
                                  frequency: bill.frequency,
                                },
                              ]
                            : [],
                        ),
                        ...openTasks.map(item => ({
                          type: "task" as const,
                          id: item.id,
                          title: item.title,
                          detail: item.amount ? formatMoney(item.amount, currency, locale) : null,
                          firstDue: item.dueDate,
                          from: item.dueDate,
                          frequency: item.repeat,
                        })),
                      ],
                    })}
                    previousHref={remindersHref({ ...state, month: shiftMonth(state.month, -1) }, thisMonth)}
                    nextHref={remindersHref({ ...state, month: shiftMonth(state.month, 1) }, thisMonth)}
                    thisMonthHref={remindersHref({ ...state, month: thisMonth }, thisMonth)}
                    besideForm={canEdit}
                    t={t}
                  />
                </Panel>
              ) : (
                <Panel title={t("list.title")} subtitle={t("list.subtitle")}>
                  <TaskPanel
                    items={listRows}
                    done={doneTasks}
                    members={members}
                    canEdit={canEdit}
                    today={today}
                    emptyText={filter ? t("tasks.emptyFiltered", { kind: t(`kinds.${filter}`) }) : t("tasks.empty")}
                  />
                  {showBills && !billRows.length ? (
                    <p className="mt-4 text-xs text-slate-400">
                      {t("bills.empty")}{" "}
                      <Link href="/categories" className="text-cyan-300 underline-offset-2 hover:underline">
                        {t("bills.emptyLink")}
                      </Link>
                    </p>
                  ) : null}
                </Panel>
              )}
            </div>

            {addForm}
          </div>
        </main>
      </div>
    </Messages>
  );
}

/** A bill or task as a series of due dates: one date, or a repeat counted from firstDue. */
type ReminderSeries = Omit<CalendarEntry, "key" | "overdue"> & {
  id: string;
  firstDue: string;
  /** No dates before this one (a bill's next unpaid date). */
  from: string;
  frequency: Parameters<typeof datesBetween>[1];
};

/** The month grid with each day's reminders, labels in the reader's language. */
function calendarProps({ month, today, locale, series }: { month: string; today: string; locale: string; series: ReminderSeries[] }) {
  const { first, last } = monthBounds(month);
  const byDate = new Map<string, CalendarEntry[]>();
  for (const { id, firstDue, from, frequency, ...entry } of series) {
    for (const date of datesBetween(firstDue, frequency, from > first ? from : first, last)) {
      const list = byDate.get(date) ?? [];
      list.push({ ...entry, key: `${entry.type}-${id}-${date}`, overdue: date < today });
      byDate.set(date, list);
    }
  }
  const grid = monthGrid(month);
  const weeks: CalendarDay[][] = grid.map(week =>
    week.map(date => {
      const inMonth = monthOf(date) === month;
      return {
        date,
        dayNumber: Number(date.slice(8)),
        label: `${formatWeekday(date, locale, "long")} ${formatDay(date, locale)}`,
        inMonth,
        isToday: date === today,
        entries: inMonth ? (byDate.get(date) ?? []) : [],
      };
    }),
  );
  return { monthLabel: formatMonth(first, locale), weekdays: grid[0].map(date => formatWeekday(date, locale)), weeks };
}
