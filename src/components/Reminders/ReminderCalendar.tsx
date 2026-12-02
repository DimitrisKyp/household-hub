// The Reminders calendar: one month of bills and tasks by due date, repeats included. A Server
// Component: the month comes from the URL (?month=2027-01) and the arrows are links, so it needs no
// JavaScript. With room for it, the month grid (a table); otherwise a list of the days with something due.
// It's for looking ahead: Done and Paid are in the list view.
import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";
import type { Translator } from "@/i18n/translate";

/** One reminder on one day. A bill shows its amount in `detail`. */
export type CalendarEntry = {
  key: string;
  title: string;
  detail: string | null;
  type: "bill" | "task";
  overdue: boolean;
};

export type CalendarDay = {
  date: string;
  dayNumber: number;
  /** The full date, read out by screen readers ("Wednesday 2 Dec 2026"). */
  label: string;
  /** false for the days of the months before and after, shown faded and without reminders. */
  inMonth: boolean;
  isToday: boolean;
  entries: CalendarEntry[];
};

type ReminderCalendarProps = {
  monthLabel: string;
  /** Short weekday names, Monday first. */
  weekdays: string[];
  weeks: CalendarDay[][];
  previousHref: string;
  nextHref: string;
  thisMonthHref: string;
  /**
   * The add form sits beside it on wide screens (lg and up). The column is then too narrow for a
   * readable grid at lg, so the list of days is shown there and the grid only from xl.
   */
  besideForm?: boolean;
  t: Translator;
};

// Whole class names, not built from pieces: Tailwind only generates the classes it finds written out.
const LAYOUTS = {
  full: { grid: "hidden md:table", agenda: "md:hidden" },
  besideForm: { grid: "hidden md:table lg:hidden xl:table", agenda: "md:hidden lg:block xl:hidden" },
};

const ENTRY_TONES = {
  bill: "border-rose-400/30 bg-rose-400/10 text-rose-100",
  task: "border-cyan-400/30 bg-cyan-400/10 text-cyan-100",
  overdue: "border-amber-400/50 bg-amber-400/15 text-amber-100",
};

/** Reminders shown in a day of the grid; the rest open from "+N more". Keeps every week one short row. */
const SHOWN_PER_DAY = 2;

/** compact: one line, cut short with "…" (the grid). Otherwise the amount goes on its own line (the list of days). */
function Entry({ entry, compact = false, t }: { entry: CalendarEntry; compact?: boolean; t: Translator }) {
  return (
    <li
      className={`rounded border px-1 text-xs leading-4 ${compact ? "truncate" : "py-0.5"} ${ENTRY_TONES[entry.overdue ? "overdue" : entry.type]}`}
      title={entry.detail ? `${entry.title} · ${entry.detail}` : entry.title}
    >
      {/* Not by colour alone: overdue ones are marked in text too. */}
      {entry.overdue ? (
        <>
          <span aria-hidden="true" className="mr-1 font-bold">
            !
          </span>
          <span className="sr-only">{t("calendar.overdue")}: </span>
        </>
      ) : null}
      <span className={compact ? "" : "break-words"}>{entry.title}</span>
      {entry.detail ? (
        <span className={compact ? "ml-1 font-semibold opacity-80" : "block font-semibold opacity-80"}>{entry.detail}</span>
      ) : null}
    </li>
  );
}

export default function ReminderCalendar({
  monthLabel,
  weekdays,
  weeks,
  previousHref,
  nextHref,
  thisMonthHref,
  besideForm = false,
  t,
}: ReminderCalendarProps) {
  const layout = LAYOUTS[besideForm ? "besideForm" : "full"];
  const daysWithEntries = weeks.flat().filter(day => day.inMonth && day.entries.length);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-white capitalize" aria-live="polite">
          {monthLabel}
        </h3>
        <nav aria-label={t("calendar.navLabel")} className="flex items-center gap-2">
          <Link href={previousHref} className={buttonClasses({ variant: "secondary", size: "xs" })} aria-label={t("calendar.previous")}>
            <span aria-hidden="true">←</span>
          </Link>
          <Link href={thisMonthHref} className={buttonClasses({ variant: "secondary", size: "xs" })}>
            {t("calendar.thisMonth")}
          </Link>
          <Link href={nextHref} className={buttonClasses({ variant: "secondary", size: "xs" })} aria-label={t("calendar.next")}>
            <span aria-hidden="true">→</span>
          </Link>
        </nav>
      </div>

      {/* Enough room: the month grid. */}
      <table className={`w-full table-fixed border-collapse ${layout.grid}`}>
        <caption className="sr-only">{t("calendar.caption", { month: monthLabel })}</caption>
        <thead>
          <tr>
            {weekdays.map(name => (
              <th key={name} scope="col" className="pb-1 text-xs font-semibold tracking-wide text-slate-400 uppercase">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map(week => (
            <tr key={week[0].date}>
              {week.map(day => (
                <td
                  key={day.date}
                  aria-current={day.isToday ? "date" : undefined}
                  className={`h-16 border border-white/5 p-1 align-top ${day.inMonth ? "bg-white/[0.03]" : "bg-transparent"} ${
                    day.isToday ? "ring-1 ring-cyan-400/60 ring-inset" : ""
                  }`}
                >
                  <span className="sr-only">{day.label}</span>
                  <span
                    aria-hidden="true"
                    className={`block text-xs leading-4 font-medium ${
                      day.isToday ? "text-cyan-300" : day.inMonth ? "text-slate-300" : "text-slate-600"
                    }`}
                  >
                    {day.dayNumber}
                  </span>
                  {day.entries.length ? (
                    <ul className="mt-0.5 space-y-0.5">
                      {day.entries.slice(0, SHOWN_PER_DAY).map(entry => (
                        <Entry key={entry.key} entry={entry} compact t={t} />
                      ))}
                    </ul>
                  ) : null}
                  {/* The rest on demand: <details> opens with a click or the keyboard, no JavaScript needed. */}
                  {day.entries.length > SHOWN_PER_DAY ? (
                    <details className="mt-0.5">
                      <summary className="cursor-pointer text-[11px] leading-4 text-slate-400 select-none hover:text-white">
                        {t("calendar.more", { count: day.entries.length - SHOWN_PER_DAY })}
                      </summary>
                      <ul className="mt-0.5 space-y-0.5">
                        {day.entries.slice(SHOWN_PER_DAY).map(entry => (
                          <Entry key={entry.key} entry={entry} compact t={t} />
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {/* Not enough room: only the days with something due. */}
      <div className={layout.agenda}>
        {daysWithEntries.length ? (
          <ol aria-label={t("calendar.caption", { month: monthLabel })} className="space-y-3">
            {daysWithEntries.map(day => (
              <li key={day.date} aria-current={day.isToday ? "date" : undefined}>
                <p className={`mb-1 text-xs font-semibold ${day.isToday ? "text-cyan-300" : "text-slate-300"}`}>{day.label}</p>
                <ul className="space-y-1">
                  {day.entries.map(entry => (
                    <Entry key={entry.key} entry={entry} t={t} />
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        ) : null}
      </div>

      {daysWithEntries.length ? null : <p className="text-sm text-slate-500">{t("calendar.empty", { month: monthLabel })}</p>}
    </div>
  );
}
