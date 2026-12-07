// Google's Gemini through its REST API (GEMINI_API_KEY, from Google AI Studio). A key without
// billing stays on the free tier: a few requests a minute and a daily quota, and Google may use
// what is sent to improve its products. Fine for showing the feature on demo data.
//
// streamGenerateContent with alt=sse answers in server-sent events, each a JSON chunk with the next
// piece of text; the last ones carry why it stopped (finishReason) and the token counts. The answer
// follows the JSON schema given (responseJsonSchema) and is checked again here, since nothing like
// the Anthropic SDK's parsed_output does it for us. GEMINI_BASE_URL points the tests at a stand-in.
import "server-only";
import * as z from "zod";
import { AiError, type AiModel, type AiUsage } from "./types";

/** The cheapest current Gemini model on the free tier; "minimal" thinking: the first word in under a second. */
const MODEL = "gemini-3.5-flash-lite";
/** Like the SDK's: a stuck request gives up well before the route's 60 seconds. */
const TIMEOUT_MS = 55_000;
/** Tries again after a 500 or 503 (overloaded), which the free tier often answers at busy times. */
const RETRIES = 2;
/** Why it stopped, when it's the safety filters saying no. */
const REFUSALS = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY"]);

type Chunk = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

const baseUrl = () => (process.env.GEMINI_BASE_URL ?? "https://generativelanguage.googleapis.com").replace(/\/$/, "");

/** The schema as JSON Schema, without the "$schema" line the API doesn't need. */
function jsonSchema(schema: z.ZodType) {
  const result: Record<string, unknown> = { ...z.toJSONSchema(schema) };
  delete result.$schema;
  return result;
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Sends the request, trying again after an overloaded answer; the streaming response, or throws. */
async function send(body: object, signal: AbortSignal, outerSignal: AbortSignal): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      // Each try waits for the one before: that's what trying again means.
      // eslint-disable-next-line no-await-in-loop
      response = await fetch(`${baseUrl()}/v1beta/models/${MODEL}:streamGenerateContent?alt=sse`, {
        method: "POST",
        // In a header, not the URL (?key=), so it never ends up in a log of URLs.
        headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY ?? "" },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (outerSignal.aborted) throw error;
      // Our timeout: busy. Anything else is a connection that never got through (no network, a
      // certificate that isn't trusted, as behind an antivirus proxy): "failed", logged with its cause.
      throw new AiError(signal.aborted ? "busy" : "failed", null, { cause: error });
    }
    if (response.ok && response.body) return response;

    // eslint-disable-next-line no-await-in-loop
    const detail = (await response.text().catch(() => "")).slice(0, 500);
    if ((response.status === 500 || response.status === 503) && attempt < RETRIES) {
      // eslint-disable-next-line no-await-in-loop
      await pause(500 * 2 ** attempt);
      continue;
    }
    // 429: the free tier's per-minute or daily quota is used up.
    const kind = response.status === 429 || response.status >= 500 ? "busy" : "failed";
    throw new AiError(kind, response.status, { cause: new Error(detail) });
  }
}

export const geminiModel: AiModel = {
  provider: "gemini",
  model: MODEL,
  label: "Gemini 3.5 Flash-Lite",
  async generate({ system, prompt, schema, signal: outerSignal, onText }) {
    const signal = AbortSignal.any([outerSignal, AbortSignal.timeout(TIMEOUT_MS)]);
    const response = await send(
      {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: jsonSchema(schema),
          // The answer is about 1,000 tokens; a cap, not a target.
          maxOutputTokens: 4000,
          thinkingConfig: { thinkingLevel: "minimal" },
        },
      },
      signal,
      outerSignal,
    );

    let text = "";
    let finishReason: string | null = null;
    let blockReason: string | null = null;
    const usage: AiUsage = { inputTokens: 0, outputTokens: 0 };
    const read = (event: string) => {
      const data = event
        .split(/\r?\n/)
        .filter(item => item.startsWith("data:"))
        .map(item => item.slice(5).trimStart())
        .join("\n");
      if (!data) return;
      const chunk = JSON.parse(data) as Chunk;
      const candidate = chunk.candidates?.[0];
      for (const part of candidate?.content?.parts ?? []) {
        if (part.thought || !part.text) continue; // its thinking isn't part of the answer
        text += part.text;
        onText(part.text);
      }
      finishReason = candidate?.finishReason ?? finishReason;
      blockReason = chunk.promptFeedback?.blockReason ?? blockReason;
      if (chunk.usageMetadata) {
        // Each chunk has the totals so far; thinking is billed as output.
        usage.inputTokens = chunk.usageMetadata.promptTokenCount ?? 0;
        usage.outputTokens = (chunk.usageMetadata.candidatesTokenCount ?? 0) + (chunk.usageMetadata.thoughtsTokenCount ?? 0);
      }
    };

    try {
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        // A stream is read one piece after another, in order: waiting in the loop is the point.
        // eslint-disable-next-line no-await-in-loop
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? ""; // the last one may be cut off; it's completed by the next piece
        events.forEach(read);
      }
      read(buffer);
    } catch (error) {
      if (outerSignal.aborted) throw error;
      if (error instanceof SyntaxError) return { status: "incomplete", reason: "unreadable_stream", usage };
      throw new AiError(signal.aborted ? "busy" : "failed", null, { cause: error }); // timed out, or dropped halfway
    }

    const stopped = finishReason as string | null;
    const blocked = blockReason as string | null;
    if (blocked || (stopped && REFUSALS.has(stopped))) return { status: "refused", reason: blocked ?? stopped, usage };
    if (stopped !== "STOP") return { status: "incomplete", reason: stopped, usage };
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { status: "incomplete", reason: "invalid_json", usage };
    }
    const checked = schema.safeParse(parsed);
    if (!checked.success) return { status: "incomplete", reason: "invalid_output", usage };
    return { status: "done", output: checked.data, usage };
  },
};
