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
};
