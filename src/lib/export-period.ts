// The period an Excel export covers: a preset (this month, last year...) or a custom from–to
// range. Pure functions on "YYYY-MM-DD" strings, so they're easy to test and safe anywhere.
//
// Queries use half-open ranges [from, to): `to` is the day after the last day included, like
// DateRange in services/expenses.ts. null = open on that side ("all time", or a range given only
// a start or only an end).

export const EXPORT_PERIODS = ["thisMonth", "lastMonth", "thisYear", "lastYear", "all", "custom"] as const;
export type ExportPeriod = (typeof EXPORT_PERIODS)[number];

/** [from, to) as "YYYY-MM-DD"; null = no bound on that side. */
export type ExportRange = { from: string | null; to: string | null };

export type ResolvedExportPeriod = {
  period: ExportPeriod;
  range: ExportRange;
  /** The first and last day included, for labels and the file name (null = open). */
  first: string | null;
  last: string | null;
};

/** Translation keys in the "export" messages. */
export type ExportPeriodError = "errors.invalidDate" | "errors.fromAfterTo";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-02-30" has the right shape but isn't a day: only dates that survive a round trip count. */
export function isIsoDate(value: string) {
  if (!ISO_DATE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** The day after (or before, with -1) an ISO date. */
export function addDays(isoDate: string, days: number) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

const monthStart = (year: number, month: number) => {
  // month may be 0 or 13: Date.UTC rolls it into the year before or after.
  const date = new Date(Date.UTC(year, month - 1, 1));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-01`;
};

const parsePeriod = (value: unknown): ExportPeriod => EXPORT_PERIODS.find(period => period === value) ?? "thisMonth";

/**
 * The range for a period chosen in the form. `today` is in the household's timezone.
 * Custom: `from` and `to` are the first and last day to include (either may be empty).
 */
export function resolveExportPeriod(
  input: { period?: string | null; from?: string | null; to?: string | null },
  today: string,
): { ok: true; value: ResolvedExportPeriod } | { ok: false; error: ExportPeriodError } {
  const period = parsePeriod(input.period);
  const [year, month] = today.split("-").map(Number);
  const between = (from: string | null, to: string | null) => ({
    ok: true as const,
    value: { period, range: { from, to }, first: from, last: to ? addDays(to, -1) : null },
  });

  switch (period) {
    case "thisMonth":
      return between(monthStart(year, month), monthStart(year, month + 1));
    case "lastMonth":
      return between(monthStart(year, month - 1), monthStart(year, month));
    case "thisYear":
      return between(`${year}-01-01`, `${year + 1}-01-01`);
    case "lastYear":
      return between(`${year - 1}-01-01`, `${year}-01-01`);
    case "all":
      return between(null, null);
    case "custom": {
      const from = input.from?.trim() || null;
      const last = input.to?.trim() || null;
      if ((from && !isIsoDate(from)) || (last && !isIsoDate(last))) return { ok: false, error: "errors.invalidDate" };
      if (from && last && from > last) return { ok: false, error: "errors.fromAfterTo" };
      return between(from, last ? addDays(last, 1) : null);
    }
  }
}

/** "household-hub-2026-11-01_2026-11-30.xlsx"; open sides read "start" / today's date. */
export function exportFileName({ first, last }: Pick<ResolvedExportPeriod, "first" | "last">, today: string) {
  return `household-hub-${first ?? "start"}_${last ?? today}.xlsx`;
}
