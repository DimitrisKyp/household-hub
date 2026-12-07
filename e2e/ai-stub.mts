// Stand-ins for the language model APIs behind the AI month summary: Gemini's streamGenerateContent
// and Claude's Messages API. Each streams the same fixed answer the way the real one does, and
// refuses requests that don't look like the app's. Served by e2e/market-stub.mts for the browser
// tests, and by tests/unit/ai-providers.test.ts.
import type http from "node:http";

/** The month summary the fake model writes. "e999" is a made-up reference the app must drop. */
export const STUB_SUMMARY = {
  headline: "Groceries ran over this month.",
  summary: "You spent more than usual, mostly on groceries, which went past their limit.",
  flags: [
    { severity: "info", title: "New spending on transport", detail: "Transport had no spending in the months before.", refs: [] },
    { severity: "alert", title: "Groceries over the limit", detail: "Groceries came to 700 against a limit of 650.", refs: ["c1", "e999"] },
  ],
};

/**
 * How the next Gemini requests are answered, for tests of the error paths: each request takes the
 * first one left (then "ok" once they run out). "overloaded" is a 503, "quota" a 429, "blocked" the
 * safety filters stopping it, "cut" an answer that ends early.
 */
export type GeminiScript = ("ok" | "overloaded" | "quota" | "blocked" | "cut")[];
const geminiScript: GeminiScript = [];
export const scriptGemini = (steps: GeminiScript) => geminiScript.splice(0, geminiScript.length, ...steps);

const pieces = (text: string) => text.match(/.{1,12}/gs) ?? [];
const json = (response: http.ServerResponse, status: number, body: object) => {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
};

function readBody(request: http.IncomingMessage) {
  return new Promise<Record<string, unknown>>(resolve => {
    let raw = "";
    request.on("data", chunk => (raw += chunk));
    request.on("end", () => resolve(JSON.parse(raw || "{}")));
  });
}

// ── Gemini (POST /v1beta/models/<model>:streamGenerateContent?alt=sse) ───────

export const GEMINI_MODEL = "gemini-3.5-flash-lite";

function checkGeminiRequest(request: http.IncomingMessage, url: URL, body: Record<string, unknown>) {
  const config = body.generationConfig as Record<string, unknown> | undefined;
  if (!request.headers["x-goog-api-key"]) return "API key not valid";
  if (url.searchParams.get("alt") !== "sse") return "expected a streaming request (alt=sse)";
  if (config?.responseMimeType !== "application/json" || typeof config.responseJsonSchema !== "object") return "expected a JSON schema";
  if ("$schema" in (config.responseJsonSchema as object)) return "unexpected $schema in responseJsonSchema";
  return null;
}

/** Handles the request if it is one for Gemini; false if it isn't. */
export function handleGemini(request: http.IncomingMessage, response: http.ServerResponse, url: URL) {
  const path = /^\/v1beta\/models\/([^/:]+):streamGenerateContent$/.exec(url.pathname);
  if (request.method !== "POST" || !path) return false;
  void readBody(request).then(body => {
    if (path[1] !== GEMINI_MODEL) return json(response, 404, { error: { code: 404, message: "model not found", status: "NOT_FOUND" } });
    const problem = checkGeminiRequest(request, url, body);
    if (problem) return json(response, 400, { error: { code: 400, message: problem, status: "INVALID_ARGUMENT" } });

    const step = geminiScript.shift() ?? "ok";
    if (step === "overloaded") return json(response, 503, { error: { code: 503, message: "high demand", status: "UNAVAILABLE" } });
    if (step === "quota") return json(response, 429, { error: { code: 429, message: "quota exceeded", status: "RESOURCE_EXHAUSTED" } });

    const event = (data: object) => `data: ${JSON.stringify(data)}\r\n\r\n`;
    const usage = (output: number) => ({ promptTokenCount: 1200, candidatesTokenCount: output, totalTokenCount: 1200 + output });
    const chunk = (text: string, extra: object = {}) => ({
      candidates: [{ content: { parts: [{ text }], role: "model" }, index: 0, ...extra }],
      modelVersion: GEMINI_MODEL,
    });
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    if (step === "blocked") return response.end(event({ candidates: [{ finishReason: "SAFETY", index: 0 }], usageMetadata: usage(0) }));
    const text = pieces(JSON.stringify(STUB_SUMMARY));
    const sent = step === "cut" ? text.slice(0, 4) : text;
    for (const piece of sent) response.write(event({ ...chunk(piece), usageMetadata: usage(10) }));
    response.end(event({ ...chunk("", { finishReason: step === "cut" ? "MAX_TOKENS" : "STOP" }), usageMetadata: usage(180) }));
  });
  return true;
}

// ── Claude Messages API (POST /v1/messages) ─────────────────────────────────

/** The request must look like what the app sends: anything else is a 400, like the real API. */
function checkMessagesRequest(body: Record<string, unknown>) {
  const format = (body.output_config as { format?: { type?: string } } | undefined)?.format;
  if (body.model !== "claude-haiku-5-5") return "unexpected model";
  if (format?.type !== "json_schema") return "expected structured outputs";
  if (body.stream !== true) return "expected a streaming request";
  if ("temperature" in body) return "temperature is not supported on this model";
  return null;
}

/** Handles the request if it is one for Claude; false if it isn't. */
export function handleClaude(request: http.IncomingMessage, response: http.ServerResponse, url: URL) {
  if (request.method !== "POST" || url.pathname !== "/v1/messages") return false;
  void readBody(request).then(body => {
    const problem = checkMessagesRequest(body);
    if (problem) return json(response, 400, { type: "error", error: { type: "invalid_request_error", message: problem } });

    const event = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.write(
      event("message_start", {
        message: {
          id: "msg_e2e",
          type: "message",
          role: "assistant",
          model: "claude-haiku-5-5",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 1200, output_tokens: 1 },
        },
      }),
    );
    response.write(event("content_block_start", { index: 0, content_block: { type: "text", text: "" } }));
    for (const piece of pieces(JSON.stringify(STUB_SUMMARY))) {
      response.write(event("content_block_delta", { index: 0, delta: { type: "text_delta", text: piece } }));
    }
    response.write(event("content_block_stop", { index: 0 }));
    response.write(event("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 180 } }));
    response.end(event("message_stop", {}));
  });
  return true;
}
