// POST /api/insights/summary { month: "YYYY-MM" }: has the language model summarize a month and
// flag anything unusual (lib/month-summary.ts), streaming its answer to the page as it's written.
//
// The answer is a stream of JSON lines (application/x-ndjson), one event each:
//   { "type": "delta", "text": "..." }   a piece of the model's JSON answer, as it arrives
//   { "type": "done", "summary": {...} }  the checked, stored summary (replaces what was shown)
//   { "type": "error", "error": "busy" }  it failed; the key of the message to show
// Asking again for a month whose data hasn't changed answers "done" straight from storage: no
// request to the model, no cost.
//
// A POST that spends money, so it only answers the app's own pages: the session cookie isn't sent
// with cross-site POSTs (SameSite=Lax), and Sec-Fetch-Site is checked as well.
import { getLocale } from "@/i18n/server";
import { AiError, aiModel } from "@/lib/ai";
import { getSession, householdContextFor } from "@/lib/dal";
import { todayIn } from "@/lib/format";
import {
  buildSummaryPrompt,
  finishSummary,
  parseSummaryMonth,
  SUMMARY_DAILY_LIMIT,
  summaryOutputSchema,
  SYSTEM_PROMPT,
  type SummaryError,
} from "@/lib/month-summary";
import { can } from "@/lib/policy";
import { latestSummary, loadSummaryData, saveSummary, summariesInLastDay, summaryHash } from "@/lib/services/month-summary";
import { logEvent } from "@/lib/telemetry";

// Writing a summary takes a few seconds; this leaves room for retries.
export const maxDuration = 60;

const NDJSON = { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" };
const line = (event: object) => `${JSON.stringify(event)}\n`;
/** A whole answer that is one event (from storage, or a problem found before asking the model). */
const single = (event: object, status = 200) => new Response(line(event), { status, headers: NDJSON });

export async function POST(request: Request) {
  const ai = aiModel();
  if (!ai) return new Response("Not found", { status: 404 });
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return new Response("Forbidden", { status: 403 });

  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const ctx = await householdContextFor(session.user);
  // The service checks this too (authorize in saveSummary); here it gives a clear 403 first.
  if (!ctx || !can(ctx.subject, "insights.summarize")) return new Response("Forbidden", { status: 403 });

  const body: unknown = await request.json().catch(() => null);
  const today = todayIn(ctx.timezone);
  const month = parseSummaryMonth((body as { month?: unknown } | null)?.month, today);
  if (!month) return new Response("Bad request", { status: 400 });

  const locale = await getLocale();
  const data = await loadSummaryData(ctx, { month, today, locale });
  if (!data.expenses.length) return single({ type: "error", error: "empty" satisfies SummaryError });

  const { prompt, references } = buildSummaryPrompt(data);
  const dataHash = summaryHash(ai.model, prompt);
  const stored = await latestSummary(ctx, month, locale);
  if (stored?.dataHash === dataHash) return single({ type: "done", summary: stored });
  if ((await summariesInLastDay(ctx)) >= SUMMARY_DAILY_LIMIT) {
    return single({ type: "error", error: "limit" satisfies SummaryError }, 429);
  }

  const encoder = new TextEncoder();
  const started = Date.now();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: object) => {
        try {
          controller.enqueue(encoder.encode(line(event)));
        } catch {
          // The reader left and the stream is closed; the request is being stopped (signal).
        }
      };
      const fail = (error: SummaryError, details: Record<string, unknown> = {}) => {
        logEvent("ai_summary_error", { error, ms: Date.now() - started, ...details });
        send({ type: "error", error });
      };
      try {
        const answer = await ai.generate({
          system: SYSTEM_PROMPT,
          prompt,
          schema: summaryOutputSchema,
          signal: request.signal, // stops the request (and its cost) when the reader leaves the page
          onText: text => send({ type: "delta", text }),
        });
        const { usage } = answer;
        if (answer.status === "refused") return fail("refused", { model: ai.model, reason: answer.reason, ...usage });
        if (answer.status === "incomplete") return fail("failed", { model: ai.model, reason: answer.reason, ...usage });

        const summary = await saveSummary(ctx, {
          month,
          locale,
          content: finishSummary(answer.output, references),
          dataHash,
          model: ai.model,
          ...usage,
        });
        // How long and how many tokens: what it costs. No household, user or content (see telemetry.ts).
        logEvent("ai_summary", { model: ai.model, ms: Date.now() - started, expenses: data.expenses.length, ...usage });
        send({ type: "done", summary });
      } catch (error) {
        if (request.signal.aborted) return; // they left
        if (error instanceof AiError) {
          // "failed" includes a wrong key or a bad request: a problem on our side, worth a look.
          if (error.kind === "failed") console.error("AI summary request failed", error);
          fail(error.kind, { model: ai.model, status: error.status });
        } else {
          console.error("AI summary failed", error);
          fail("failed", { model: ai.model });
        }
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed: the reader left.
        }
      }
    },
  });
  return new Response(stream, { headers: { ...NDJSON, "X-Accel-Buffering": "no" } });
}
