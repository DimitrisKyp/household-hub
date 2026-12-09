// What every language model provider (anthropic.ts, gemini.ts) offers the app: one request that
// streams a JSON answer in a given shape. The app's code never talks to a provider directly.
import type * as z from "zod";

export type AiProvider = "gemini" | "anthropic";

export type AiUsage = { inputTokens: number; outputTokens: number };

export type StructuredRequest<T> = {
  system: string;
  prompt: string;
  /** The answer's shape: sent to the provider, and the finished answer is checked against it. */
  schema: z.ZodType<T>;
  /** Stops the request (and what it costs) when it fires: the reader left. */
  signal: AbortSignal;
  /** Each piece of the answer's JSON text as it arrives. */
  onText: (text: string) => void;
};

export type StructuredAnswer<T> =
  | { status: "done"; output: T; usage: AiUsage }
  /** The model or the provider's safety filters declined. */
  | { status: "refused"; reason: string | null; usage: AiUsage }
  /** It stopped early (out of tokens, say) or the answer isn't in the asked shape. */
  | { status: "incomplete"; reason: string | null; usage: AiUsage };

/**
 * The request failed. "busy": worth trying again soon (rate limits, the free tier's quota,
 * overloaded, timed out). "failed": a problem on our side (a wrong key, a bad request).
 */
export class AiError extends Error {
  constructor(
    readonly kind: "busy" | "failed",
    readonly status: number | null,
    options?: ErrorOptions,
  ) {
    super(`AI request failed: ${kind}${status ? ` (${status})` : ""}`, options);
    this.name = "AiError";
  }
}

export type AiModel = {
  provider: AiProvider;
  /** The model's id, stored with each answer (and part of its fingerprint). */
  model: string;
  /** Its name as shown to people. */
  label: string;
  generate<T>(request: StructuredRequest<T>): Promise<StructuredAnswer<T>>;
  /** A conversation where the model may call tools, any number of times up to maxSteps requests. */
  chat(request: ChatRequest): Promise<ChatAnswer>;
};

// ── Chat with tools ──────────────────────────────────────────────────────────

/** One message of a conversation as the app keeps it: text only (tool calls aren't kept between questions). */
export type ChatTurn = { role: "user" | "assistant"; text: string };

/**
 * Something the model may call to look at data. `input` checks what the model sends before `run`
 * sees it (the model can send anything), and is sent to the provider as the tool's JSON schema.
 */
export type AiTool<Input = unknown> = {
  name: string;
  description: string;
  input: z.ZodType<Input>;
  run(input: Input): Promise<unknown>;
};

/** A tool call that was made, and how it went: shown to people as what the answer is based on. */
export type ToolUse = { name: string; input: unknown; ok: boolean; result: unknown };

export type ChatRequest = {
  system: string;
  /** The conversation so far, oldest first, ending with the user's question. */
  history: ChatTurn[];
  tools: AiTool[];
  /** Requests to the model at most; the last one can't call tools, so it has to answer. */
  maxSteps: number;
  signal: AbortSignal;
  /** Each piece of the answer's text as it arrives. */
  onText: (text: string) => void;
  /** Each tool call once it has run. */
  onTool: (use: ToolUse) => void;
};

export type ChatAnswer =
  | { status: "done"; text: string; steps: number; usage: AiUsage }
  | { status: "refused"; reason: string | null; steps: number; usage: AiUsage }
  /** It stopped early (out of tokens, say): `text` is what it wrote before. */
  | { status: "incomplete"; reason: string | null; text: string; steps: number; usage: AiUsage };
