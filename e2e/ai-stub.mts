// Stand-ins for the language model APIs behind the AI month summary: Gemini's streamGenerateContent
// and Claude's Messages API. Each streams the same fixed answer the way the real one does, and
// refuses requests that don't look like the app's. Requests with tools are the AI chat: see
// "The chat" below for how the fake model answers those. Served by e2e/market-stub.mts for the browser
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

// ── The assistant (requests with tools) ─────────────────────────────────────
// The fake model's rules: a question with "hello" in it is answered without looking anything up.
// "invite" reads the app guide's members topic, and "this page" the topic of the page the
// instructions say the user is on. "spending" calls spending_by_month for CHAT_STUB_MONTH. Any other
// question calls two tools at once (find_expenses, largest first, and budget_overview). Once the
// results are back, it answers from them, so a test can see they went through the tools.

export const CHAT_STUB_GREETING = "Hello! Ask me anything about your household's money.";
/** The month the fake model asks about when a question mentions spending. */
export const CHAT_STUB_MONTH = "2026-11";

type ToolCall = { name: string; input: Record<string, unknown> };

function chatCalls(question: string, system: string): ToolCall[] | null {
  if (/hello/i.test(question)) return null;
  if (/invite/i.test(question)) return [{ name: "app_help", input: { topic: "members" } }];
  if (/this page/i.test(question))
    return [{ name: "app_help", input: { topic: /on the "(\w+)" page/.exec(system)?.[1] ?? "getting_started" } }];
  if (/spending/i.test(question)) return [{ name: "spending_by_month", input: { from_month: CHAT_STUB_MONTH, to_month: CHAT_STUB_MONTH } }];
  return [
    { name: "find_expenses", input: { order: "largest" } },
    { name: "budget_overview", input: {} },
  ];
}

/** The answer written from the tools' results (each as the JSON the app sent back). */
export function chatAnswerFrom(results: { name: string; result: unknown }[]) {
  const sentences = results.map(({ name, result }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the app's JSON, read loosely
    const data = (result ?? {}) as Record<string, any>;
    if (data.error) return `The ${name} lookup failed: ${data.error}`;
    if (name === "find_expenses") {
      const largest = data.expenses?.[0];
      return `I found ${data.matched} expenses, ${data.total} in total${largest ? `; the largest is ${largest.title} at ${largest.amount}` : ""}.`;
    }
    if (name === "budget_overview") return `Your planned income is ${data.plannedIncomePerMonth} a month.`;
    if (name === "spending_by_month") return `You spent ${data.months?.[0]?.total} in ${data.months?.[0]?.month}.`;
    if (name === "app_help") {
      const labels = Object.keys(data.labelsAsTheUserSeesThem ?? {}).length;
      return `The ${data.topic} guide (you're ${data.yourRole}) says: ${String(data.guide).split(". ")[0]}.${labels ? ` (${labels} labels translated.)` : ""}`;
    }
    return `Looked at ${name}.`;
  });
  return sentences.join(" ");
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
    if (Array.isArray(body.tools)) return geminiChat(request, response, body);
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

type GeminiPart = {
  text?: string;
  functionCall?: { name: string; args: unknown; id?: string };
  thoughtSignature?: string;
  functionResponse?: { name: string; id?: string; response: unknown };
};
type GeminiContent = { role: string; parts: GeminiPart[] };

/** A chat request to Gemini: a tool call, or the answer once the tools' results are back. */
function geminiChat(request: http.IncomingMessage, response: http.ServerResponse, body: Record<string, unknown>) {
  const contents = (body.contents ?? []) as GeminiContent[];
  type Tools = { functionDeclarations?: { name: string; parametersJsonSchema?: unknown }[] }[];
  const declarations = (body.tools as Tools)[0]?.functionDeclarations ?? [];
  const mode = (body.toolConfig as { functionCallingConfig?: { mode?: string } } | undefined)?.functionCallingConfig?.mode;
  const fail = (message: string) => json(response, 400, { error: { code: 400, message, status: "INVALID_ARGUMENT" } });
  if (!request.headers["x-goog-api-key"]) return fail("API key not valid");
  if (!declarations.length || declarations.some(item => typeof item.parametersJsonSchema !== "object")) {
    return fail("expected function declarations");
  }
  if ("responseJsonSchema" in ((body.generationConfig ?? {}) as object)) return fail("a JSON schema and tools in one chat");

  const step = geminiScript.shift() ?? "ok";
  if (step === "overloaded") return json(response, 503, { error: { code: 503, message: "high demand", status: "UNAVAILABLE" } });
  if (step === "quota") return json(response, 429, { error: { code: 429, message: "quota exceeded", status: "RESOURCE_EXHAUSTED" } });

  const last = contents[contents.length - 1];
  const responses = last?.parts.flatMap(part => (part.functionResponse ? [part.functionResponse] : [])) ?? [];
  if (responses.length) {
    // Like the real API: the model's function calls come back with the thought signature it gave
    // (on the first call of a turn).
    const calls = contents[contents.length - 2]?.parts.filter(part => part.functionCall) ?? [];
    if (calls[0]?.thoughtSignature !== "stub-signature") return fail("Function call is missing a thought_signature");
  }
  const question = [...contents].reverse().find(item => item.role === "user" && item.parts.some(part => part.text))?.parts[0].text ?? "";
  const system = (body.systemInstruction as { parts?: { text?: string }[] } | undefined)?.parts?.[0]?.text ?? "";
  const calls = responses.length || mode === "NONE" ? null : chatCalls(question, system);

  const event = (data: object) => `data: ${JSON.stringify(data)}\r\n\r\n`;
  const usageMetadata = { promptTokenCount: 900, candidatesTokenCount: 40, totalTokenCount: 940 };
  const chunk = (parts: object[], extra: object = {}) => ({
    candidates: [{ content: { parts, role: "model" }, index: 0, ...extra }],
    usageMetadata,
  });
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  if (calls) {
    const parts = calls.map((call, index) => ({
      functionCall: { name: call.name, args: call.input, id: `call-${index}` },
      ...(index === 0 ? { thoughtSignature: "stub-signature" } : {}),
    }));
    return response.end(event(chunk(parts, { finishReason: "STOP" })));
  }
  const text = responses.length
    ? chatAnswerFrom(responses.map(item => ({ name: item.name, result: (item.response as { result?: unknown }).result ?? item.response })))
    : CHAT_STUB_GREETING;
  for (const piece of pieces(text)) response.write(event(chunk([{ text: piece }])));
  response.end(event(chunk([{ text: "" }], { finishReason: "STOP" })));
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
    if (Array.isArray(body.tools)) return claudeChat(response, body);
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

type ClaudeBlock = { type: string; text?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; content?: string };
type ClaudeMessage = { role: string; content: string | ClaudeBlock[] };

/** A chat request to Claude: tool calls, or the answer once the tool results are back. */
function claudeChat(response: http.ServerResponse, body: Record<string, unknown>) {
  const fail = (message: string) => json(response, 400, { type: "error", error: { type: "invalid_request_error", message } });
  if (body.model !== "claude-haiku-5-5") return fail("unexpected model");
  if (body.stream !== true) return fail("expected a streaming request");
  const choice = (body.tool_choice as { type?: string } | undefined)?.type;
  if (choice === "any" || choice === "tool") return fail('tool_choice: type "tool" and "any" are not supported for this model.');
  const messages = (body.messages ?? []) as ClaudeMessage[];
  const last = messages[messages.length - 1];
  const results = typeof last?.content === "string" ? [] : (last?.content.filter(block => block.type === "tool_result") ?? []);
  if (results.length) {
    // Like the real API: each result answers a tool_use in the message before.
    const before = messages[messages.length - 2];
    const ids =
      typeof before?.content === "string" ? [] : (before?.content.filter(block => block.type === "tool_use").map(block => block.id) ?? []);
    if (results.some(block => !ids.includes(block.tool_use_id))) return fail("tool_result without a matching tool_use");
  }
  const question = [...messages].reverse().find(item => item.role === "user" && typeof item.content === "string")?.content as
    | string
    | undefined;
  const calls = results.length || choice === "none" ? null : chatCalls(question ?? "", String(body.system ?? ""));

  const event = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  response.write(
    event("message_start", {
      message: {
        id: "msg_chat",
        type: "message",
        role: "assistant",
        model: "claude-haiku-5-5",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 900, output_tokens: 1 },
      },
    }),
  );
  if (calls) {
    calls.forEach((call, index) => {
      response.write(
        event("content_block_start", { index, content_block: { type: "tool_use", id: `toolu_${index}`, name: call.name, input: {} } }),
      );
      response.write(
        event("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(call.input) } }),
      );
      response.write(event("content_block_stop", { index }));
    });
    response.write(event("message_delta", { delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 40 } }));
    return response.end(event("message_stop", {}));
  }
  const text = results.length
    ? chatAnswerFrom(
        results.map(block => {
          const before = messages[messages.length - 2].content as ClaudeBlock[];
          const name = before.find(item => item.id === block.tool_use_id)?.name ?? "?";
          return { name, result: JSON.parse(block.content ?? "null") };
        }),
      )
    : CHAT_STUB_GREETING;
  response.write(event("content_block_start", { index: 0, content_block: { type: "text", text: "" } }));
  for (const piece of pieces(text)) response.write(event("content_block_delta", { index: 0, delta: { type: "text_delta", text: piece } }));
  response.write(event("content_block_stop", { index: 0 }));
  response.write(event("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 60 } }));
  response.end(event("message_stop", {}));
}
