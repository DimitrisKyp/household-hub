"use client";
// The AI summary of a month on the Insights page: what was saved for the month, and a button that
// has the model write it (again), shown word by word as it streams in from /api/insights/summary.
//
// The answer arrives as JSON lines (see the route). The "delta" events are pieces of the model's
// JSON, which is incomplete until the end; parsePartialJson reads what's there so far. The "done"
// event then replaces it with the checked, stored version. Screen readers aren't sent every word:
// the region is marked busy while it's written, and one message says when it's ready.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import Badge, { type BadgeTone } from "@/components/ui/Badge";
import Button, { buttonClasses } from "@/components/ui/Button";
import { useTranslations } from "@/i18n/client";
import { partialSummary, SUMMARY_DAILY_LIMIT, type MonthSummaryContent, type Severity, type SummaryError } from "@/lib/month-summary-draft";
import { parsePartialJson } from "@/lib/partial-json";

/** A saved summary as the page gets it. */
export type ShownSummary = { content: MonthSummaryContent; writtenLabel: string };

type Props = {
  /** The month shown ("YYYY-MM-01") and its name ("November 2026"). */
  month: string;
  monthLabel: string;
  /** The months that can be chosen, newest first: { value: "YYYY-MM", label }. */
  months: { value: string; label: string }[];
  /** The Insights range shown now, kept when another month is chosen. */
  range: string | null;
  initial: ShownSummary | null;
  /** Whether the saved summary was written from the month's current data. */
  upToDate: boolean;
  hasExpenses: boolean;
  /** Owners and editors (policy "insights.summarize"). */
  canWrite: boolean;
  /** For the "written on" date of a summary written here. */
  timezone: string;
  dateLocale: string;
};

type Writing = { status: "idle" } | { status: "writing"; text: string } | { status: "error"; error: SummaryError };

const TONE: Record<Severity, BadgeTone> = { alert: "danger", watch: "warning", info: "info" };

/** Transactions of the month, in one category if given. */
function transactionsHref(month: string, categoryId?: string) {
  const [year, number] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const params = new URLSearchParams({ from: month, to: `${month.slice(0, 8)}${lastDay}` });
  if (categoryId) params.set("category", categoryId);
  return `/transactions?${params}`;
}

export default function MonthSummary({
  month,
  monthLabel,
  months,
  range,
  initial,
  upToDate,
  hasExpenses,
  canWrite,
  timezone,
  dateLocale,
}: Props) {
  const t = useTranslations("insights");
  const [summary, setSummary] = useState(initial);
  const [current, setCurrent] = useState(upToDate);
  const [writing, setWriting] = useState<Writing>({ status: "idle" });
  const [announcement, setAnnouncement] = useState("");
  const abort = useRef<AbortController | null>(null);

  // Leaving the page stops the request (and the server stops the model).
  useEffect(() => () => abort.current?.abort(), []);

  const busy = writing.status === "writing";
  // What has arrived so far, in the shape of a finished summary (its flags link nowhere yet).
  const draft = useMemo((): MonthSummaryContent | null => {
    if (writing.status !== "writing") return null;
    const partial = partialSummary(parsePartialJson(writing.text));
    return { ...partial, flags: partial.flags.map(flag => ({ ...flag, categoryIds: [], expenseIds: [] })) };
  }, [writing]);

  async function write() {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setWriting({ status: "writing", text: "" });
    setAnnouncement(t("aiSummary.writing"));
    const failWith = (error: SummaryError) => {
      setWriting({ status: "error", error });
      setAnnouncement("");
    };

    try {
      const response = await fetch("/api/insights/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month: month.slice(0, 7) }),
        signal: controller.signal,
      });
      if (!response.body || !response.headers.get("Content-Type")?.includes("ndjson")) return failWith("failed");

      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let text = "";
      for (;;) {
        // A stream is read one piece after another, in order: waiting in the loop is the point.
        // eslint-disable-next-line no-await-in-loop
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? ""; // the last one may be cut off; it's completed by the next piece
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as
            | { type: "delta"; text: string }
            | { type: "done"; summary: { content: MonthSummaryContent; createdAt: string } }
            | { type: "error"; error: SummaryError };
          if (event.type === "delta") {
            text += event.text;
            setWriting({ status: "writing", text });
          } else if (event.type === "done") {
            const written = new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(
              new Date(event.summary.createdAt),
            );
            setSummary({ content: event.summary.content, writtenLabel: written });
            setCurrent(true);
            setWriting({ status: "idle" });
            setAnnouncement(t("aiSummary.ready"));
            return;
          } else {
            return failWith(event.error);
          }
        }
      }
      failWith("failed"); // ended without an answer
    } catch {
      if (!controller.signal.aborted) failWith("failed");
    }
  }

  const shown = draft ?? summary?.content ?? null;
  const canStart = canWrite && hasExpenses && (!summary || !current);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        {/* A plain GET form: picking a month works before JavaScript loads, and the month is in the URL. */}
        <form method="get" action="/insights" className="flex items-end gap-2">
          {range ? <input type="hidden" name="range" value={range} /> : null}
          <label className="flex flex-col gap-1 text-xs text-slate-300">
            {t("aiSummary.month")}
            <select
              name="month"
              defaultValue={month.slice(0, 7)}
              className="rounded-control border-line h-10 min-w-40 border bg-slate-950/60 px-3 text-sm text-white"
            >
              {months.map(option => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={buttonClasses({ variant: "secondary", size: "sm", className: "h-10 py-0" })}>
            {t("aiSummary.show")}
          </button>
        </form>
        {canStart ? (
          <Button type="button" size="sm" className="h-10 py-0" data-needs-connection onClick={write} pending={busy} disabled={busy}>
            {busy ? t("aiSummary.writingButton") : summary ? t("aiSummary.rewrite") : t("aiSummary.write", { month: monthLabel })}
          </Button>
        ) : null}
      </div>

      <p className="sr-only" role="status">
        {announcement}
      </p>
      {writing.status === "error" ? (
        <p role="alert" className="rounded-lg border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
          {t(`aiSummary.errors.${writing.error}`, { limit: SUMMARY_DAILY_LIMIT })}
        </p>
      ) : null}

      <section aria-label={t("aiSummary.regionLabel", { month: monthLabel })} aria-busy={busy} className="flex flex-col gap-3">
        {shown && (shown.headline || shown.summary) ? (
          <>
            <h3 className="text-base font-semibold text-white">{shown.headline}</h3>
            <p className="max-w-3xl text-sm leading-6 text-slate-200">
              {shown.summary}
              {busy && !draft?.flags.length ? (
                <span aria-hidden="true" className="ml-0.5 animate-pulse">
                  ▍
                </span>
              ) : null}
            </p>
            {shown.flags.length ? (
              <ul className="flex flex-col gap-2" aria-label={t("aiSummary.flagsLabel")}>
                {shown.flags.map((flag, index) => {
                  const linked = flag.categoryIds.length > 0 || flag.expenseIds.length > 0;
                  return (
                    <li key={index} className="rounded-xl border border-white/10 bg-slate-950/40 px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={TONE[flag.severity]}>{t(`aiSummary.severity.${flag.severity}`)}</Badge>
                        <span className="text-sm font-medium text-white">{flag.title}</span>
                      </div>
                      {flag.detail ? <p className="mt-1 text-sm leading-6 text-slate-300">{flag.detail}</p> : null}
                      {linked ? (
                        <Link
                          href={transactionsHref(month, flag.categoryIds.length === 1 ? flag.categoryIds[0] : undefined)}
                          className="mt-1 inline-block text-xs text-cyan-300 underline-offset-2 hover:underline"
                        >
                          {t("aiSummary.seeTransactions")}
                        </Link>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : !busy ? (
              <p className="text-sm text-slate-400">{t("aiSummary.noFlags")}</p>
            ) : null}
          </>
        ) : busy ? (
          <p className="text-sm text-slate-400">{t("aiSummary.reading")}</p>
        ) : !hasExpenses ? (
          <p className="text-sm text-slate-400">{t("aiSummary.noExpenses")}</p>
        ) : !summary ? (
          <p className="text-sm text-slate-400">{canWrite ? t("aiSummary.noneYet") : t("aiSummary.noneYetViewer")}</p>
        ) : null}

        {summary && !busy ? (
          <p className="text-xs text-slate-400">
            {t("aiSummary.written", { date: summary.writtenLabel })} {current ? t("aiSummary.upToDate") : t("aiSummary.outdated")}
          </p>
        ) : null}
      </section>
    </div>
  );
}
