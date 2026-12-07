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
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { getLocale } from "@/i18n/server";
import { aiEnabled, anthropic } from "@/lib/ai";
import { getSession, householdContextFor } from "@/lib/dal";
import { todayIn } from "@/lib/format";
import {
  buildSummaryPrompt,
  finishSummary,
  parseSummaryMonth,
  SUMMARY_DAILY_LIMIT,
  SUMMARY_MODEL,
  summaryOutputSchema,
  SYSTEM_PROMPT,
  type SummaryError,
} from "@/lib/month-summary";
import { can } from "@/lib/policy";
import { latestSummary, loadSummaryData, saveSummary, summariesInLastDay, summaryHash } from "@/lib/services/month-summary";
import { logEvent } from "@/lib/telemetry";

// Writing a summary takes a few seconds; this leaves room for the SDK's retries.
export const maxDuration = 60;

const NDJSON = { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" };
const line = (event: object) => `${JSON.stringify(event)}\n`;
/** A whole answer that is one event (from storage, or a problem found before asking the model). */
const single = (event: object, status = 200) => new Response(line(event), { status, headers: NDJSON });

export async function POST(request: Request) {
  if (!aiEnabled()) return new Response("Not found", { status: 404 });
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
  const dataHash = summaryHash(prompt);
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
        // Structured outputs: the API makes the answer follow summaryOutputSchema exactly, and the
        // SDK parses it (parsed_output) once it's complete. Streaming shows it while it's written.
        const answer = anthropic().messages.stream(
          {
            model: SUMMARY_MODEL,
            // Room for its thinking plus the answer (about 1,000 tokens); a cap, not a target.
            max_tokens: 8000,
            // Thinking is on by default; "low" keeps it short: a quicker first word, fewer tokens.
            output_config: { effort: "low", format: zodOutputFormat(summaryOutputSchema) },
            system: SYSTEM_PROMPT,
            messages: [{ role: "user", content: prompt }],
          },
          // Stops the request (and its cost) when the reader leaves the page.
          { signal: request.signal },
        );
        answer.on("text", text => send({ type: "delta", text }));
        const message = await answer.finalMessage();
        const usage = { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens };

        if (message.stop_reason === "refusal") return fail("refused", { category: message.stop_details?.category ?? null, ...usage });
        if (message.stop_reason !== "end_turn" || !message.parsed_output) {
          return fail("failed", { stopReason: message.stop_reason, ...usage });
        }
        const summary = await saveSummary(ctx, {
          month,
          locale,
          content: finishSummary(message.parsed_output, references),
          dataHash,
          ...usage,
        });
        // How long and how many tokens: what it costs. No household, user or content (see telemetry.ts).
        logEvent("ai_summary", { model: SUMMARY_MODEL, ms: Date.now() - started, expenses: data.expenses.length, ...usage });
        send({ type: "done", summary });
      } catch (error) {
        if (error instanceof Anthropic.APIUserAbortError || request.signal.aborted) return; // they left
        if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError) {
          fail("busy", { status: error.status });
        } else if (error instanceof Anthropic.APIError) {
          // Includes a wrong or missing key (401) and bad requests (400): a problem on our side.
          console.error("AI summary request failed", error);
          fail("failed", { status: error.status ?? null });
        } else {
          console.error("AI summary failed", error);
          fail("failed");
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
