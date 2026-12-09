// The parts of the AI month summary the browser needs too (components/Insights/MonthSummary.tsx):
// its shape, and reading a partly written answer while it streams in. Kept apart from
// lib/month-summary.ts so the page's JavaScript doesn't carry the prompt and zod.

/** Summaries one household may have written per 24 hours. Answers from storage don't count. */
export const SUMMARY_DAILY_LIMIT = 10;

export const SEVERITIES = ["alert", "watch", "info"] as const;
export type Severity = (typeof SEVERITIES)[number];

/** What can go wrong, as the keys of the messages the page shows (insights.aiSummary.errors.<key>). */
export type SummaryError = "busy" | "failed" | "refused" | "limit" | "empty";

/** A flag as stored and shown: the references turned back into ids. */
export type SummaryFlag = { severity: Severity; title: string; detail: string; categoryIds: string[]; expenseIds: string[] };
/** What is stored in month_summary.content and shown on the page. */
export type MonthSummaryContent = { headline: string; summary: string; flags: SummaryFlag[] };

/** A reference in the prompt ("e3", "c2") and what it stands for. */
export type Reference = { kind: "expense" | "category"; id: string };

/** A partly written answer (while it streams in), as far as it can be shown: complete fields only. */
export function partialSummary(value: unknown): {
  headline: string;
  summary: string;
  flags: Omit<SummaryFlag, "categoryIds" | "expenseIds">[];
} {
  const record = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const text = (field: unknown) => (typeof field === "string" ? field : "");
  const flags = Array.isArray(record.flags) ? record.flags : [];
  return {
    headline: text(record.headline),
    summary: text(record.summary),
    flags: flags.flatMap(flag => {
      const item = (flag && typeof flag === "object" ? flag : {}) as Record<string, unknown>;
      const severity = SEVERITIES.find(value => value === item.severity);
      return severity && text(item.title) ? [{ severity, title: text(item.title), detail: text(item.detail) }] : [];
    }),
  };
}
