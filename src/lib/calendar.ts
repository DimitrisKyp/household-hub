// The Reminders calendar on plain data: which month to show, the weeks of that month, and every
// date a reminder falls on in it (repeats included). No database or server-only imports, so it's
// unit-tested directly. Dates are "YYYY-MM-DD", months "YYYY-MM".
import { addDays, nextDueDate, type RepeatFrequency } from "@/lib/reminders";

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A "YYYY-MM" from the URL, or `fallback` (this month) when it's missing or malformed. */
export function parseMonth(value: unknown, fallback: string): string {
  return typeof value === "string" && MONTH_PATTERN.test(value) ? value : fallback;
}

/** The month a date is in: "2026-12-02" → "2026-12". */
export const monthOf = (isoDate: string) => isoDate.slice(0, 7);

/** A month plus (or minus) a number of months: shiftMonth("2026-12", 1) → "2027-01". */
export function shiftMonth(month: string, by: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const index = year * 12 + (monthNumber - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** First and last day of a month: "2026-02" → { first: "2026-02-01", last: "2026-02-28" }. */
export function monthBounds(month: string): { first: string; last: string } {
  const first = `${month}-01`;
  return { first, last: addDays(`${shiftMonth(month, 1)}-01`, -1) };
}

/**
 * The calendar grid for a month: whole weeks, Monday first, as dates. The first and last week
 * are filled with days of the months around it (shown faded).
 */
export function monthGrid(month: string): string[][] {
  const { first, last } = monthBounds(month);
  const [year, monthNumber] = month.split("-").map(Number);
  // getUTCDay: 0 = Sunday. Days to go back to that week's Monday.
  const back = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7;
  const weeks: string[][] = [];
  for (let start = addDays(first, -back); start <= last; start = addDays(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, day) => addDays(start, day)));
  }
  return weeks;
}

/**
 * Every due date of a reminder between `from` and `to` (both included). `firstDue` anchors the
 * series: a monthly bill first due 31 Jan falls on 28 Feb and 31 Mar, not on 28 Mar. Without a
 * frequency it's a one-off: just `firstDue`, if it's in range.
 */
export function datesBetween(firstDue: string, frequency: RepeatFrequency | null, from: string, to: string): string[] {
  const dates: string[] = [];
  let date = firstDue >= from ? firstDue : frequency ? nextDueDate({ dueOn: firstDue, frequency, paidThrough: addDays(from, -1) }) : null;
  while (date && date <= to) {
    dates.push(date);
    if (!frequency) break;
    date = nextDueDate({ dueOn: firstDue, frequency, paidThrough: date });
  }
  return dates;
}
