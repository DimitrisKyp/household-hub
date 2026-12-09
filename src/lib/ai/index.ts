// The language model behind the AI features, chosen by which key is set:
//   GEMINI_API_KEY     Google's Gemini, free tier (the default when set)
//   ANTHROPIC_API_KEY  Anthropic's Claude, paid
// AI_PROVIDER ("gemini" or "anthropic") picks one when both are set. With neither, the AI features
// are switched off and hidden. Both providers offer the same thing (types.ts), so the rest of the
// app doesn't know which one it talks to.
import "server-only";
import { anthropicModel } from "./anthropic";
import { geminiModel } from "./gemini";
import type { AiModel, AiProvider } from "./types";

export { AiError } from "./types";
export type { AiModel, AiProvider, AiTool, AiUsage, ChatAnswer, ChatTurn, StructuredAnswer, ToolUse } from "./types";

const MODELS: Record<AiProvider, { model: AiModel; key: string }> = {
  gemini: { model: geminiModel, key: "GEMINI_API_KEY" },
  anthropic: { model: anthropicModel, key: "ANTHROPIC_API_KEY" },
};

/** The model the AI features use, or null when they are switched off (no key). */
export function aiModel(): AiModel | null {
  const hasKey = (provider: AiProvider) => Boolean(process.env[MODELS[provider].key]);
  const chosen = process.env.AI_PROVIDER as AiProvider | undefined;
  if (chosen && chosen in MODELS && hasKey(chosen)) return MODELS[chosen].model;
  const provider = (["gemini", "anthropic"] as const).find(hasKey);
  return provider ? MODELS[provider].model : null;
}

/** Whether the AI features are on (an API key is set). */
export const aiEnabled = () => aiModel() !== null;
