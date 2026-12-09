// POST /api/assistant { messages: [{ role, text }, ...], page: "/budget" }: the AI assistant, open
// from every page. The model answers the last question, looking up the numbers and the app's guide
// with read-only tools (lib/services/assistant.ts) as many times as it needs, up to CHAT_MAX_STEPS
// requests. `page` is where it was asked, so "this page" means something.
//
// The answer is a stream of JSON lines (application/x-ndjson), one ChatEvent each:
//   { "type": "source", "source": {...} }  a lookup it made (shown under the answer)
//   { "type": "delta", "text": "..." }     a piece of the answer, as it arrives
//   { "type": "done", "status": "done" }   finished ("incomplete": it stopped early)
//   { "type": "error", "error": "busy" }   it failed; the key of the message to show
//
// The conversation isn't stored: the page sends it with each question. A POST that spends money,
// so it only answers the app's own pages (SameSite cookies, and Sec-Fetch-Site checked).
import { getLocale } from "@/i18n/server";
import { AiError, aiModel, type ToolUse } from "@/lib/ai";
import { getSession, householdContextFor } from "@/lib/dal";
import { todayIn } from "@/lib/format";
import {
  CHAT_DAILY_LIMIT,
  CHAT_MAX_STEPS,
  chatSystemPrompt,
  describeSource,
  readChatRequest,
  type ChatError,
  type ChatEvent,
} from "@/lib/assistant";
import { can } from "@/lib/policy";
import { chatTools, chatTurnsInLastDay, recordChatTurn } from "@/lib/services/assistant";
import { logEvent } from "@/lib/telemetry";

// An answer with a few rounds of lookups takes several seconds; this leaves room for retries.
export const maxDuration = 60;

const NDJSON = { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" };
const line = (event: ChatEvent) => `${JSON.stringify(event)}\n`;
const single = (event: ChatEvent, status = 200) => new Response(line(event), { status, headers: NDJSON });

export async function POST(request: Request) {
  const ai = aiModel();
  if (!ai) return new Response("Not found", { status: 404 });
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return new Response("Forbidden", { status: 403 });

  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const ctx = await householdContextFor(session.user);
  if (!ctx || !can(ctx.subject, "assistant.ask")) return new Response("Forbidden", { status: 403 });

  const asked = readChatRequest(await request.json().catch(() => null));
  if (!asked) return single({ type: "error", error: "invalid" }, 400);
  if ((await chatTurnsInLastDay(ctx)) >= CHAT_DAILY_LIMIT) return single({ type: "error", error: "limit" }, 429);

  const today = todayIn(ctx.timezone);
  const locale = await getLocale();
  const encoder = new TextEncoder();
  const started = Date.now();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: ChatEvent) => {
        try {
          controller.enqueue(encoder.encode(line(event)));
        } catch {
          // The reader left and the stream is closed; the request is being stopped (signal).
        }
      };
      const fail = (error: ChatError, details: Record<string, unknown> = {}) => {
        logEvent("ai_chat_error", { error, model: ai.model, ms: Date.now() - started, ...details });
        send({ type: "error", error });
      };

      let wrote = false;
      let toolCalls = 0;
      // Text written before a lookup ("Let me check…") and the answer after it are two paragraphs.
      let paragraph = false;
      try {
        const answer = await ai.chat({
          system: chatSystemPrompt({ today, currency: ctx.currency, locale, page: asked.page }),
          history: asked.history,
          tools: chatTools(ctx, { today, locale }),
          maxSteps: CHAT_MAX_STEPS,
          signal: request.signal, // stops the request (and its cost) when the reader leaves
          onText: text => {
            if (!text) return;
            send({ type: "delta", text: paragraph && wrote ? `\n\n${text}` : text });
            wrote = true;
            paragraph = false;
          },
          onTool: (use: ToolUse) => {
            toolCalls++;
            paragraph = true;
            const source = describeSource(use);
            if (source) send({ type: "source", source });
          },
        });
        const { usage, steps } = answer;
        await recordChatTurn(ctx, { model: ai.model, steps, toolCalls, ...usage });
        // How long, how many steps and tokens: what it costs. No household, user or content.
        logEvent("ai_chat", { model: ai.model, status: answer.status, ms: Date.now() - started, steps, toolCalls, ...usage });
        if (answer.status === "refused") return send({ type: "error", error: "refused" });
        if (answer.status === "incomplete" && !answer.text.trim()) return send({ type: "error", error: "failed" });
        send({ type: "done", status: answer.status === "done" && answer.text.trim() ? "done" : "incomplete" });
      } catch (error) {
        if (request.signal.aborted) return; // they left
        if (error instanceof AiError) {
          if (error.kind === "failed") console.error("AI chat request failed", error);
          fail(error.kind, { status: error.status, toolCalls });
        } else {
          console.error("AI chat failed", error);
          fail("failed", { toolCalls });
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
