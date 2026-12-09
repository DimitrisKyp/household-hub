// What both providers do with tools: describe them as JSON Schema, and run a call the model made.
import "server-only";
import * as z from "zod";
import type { AiTool, ToolUse } from "./types";

/** A schema as JSON Schema, without the "$schema" line the APIs don't need. */
export function jsonSchema(schema: z.ZodType) {
  const result: Record<string, unknown> = { ...z.toJSONSchema(schema) };
  delete result.$schema;
  return result;
}

/**
 * Runs the tool the model asked for. Its input is checked first: a made-up tool, a wrong input or
 * a failing tool becomes an error result the model reads (and can correct), never an exception.
 */
export async function runTool(tools: AiTool[], name: string, input: unknown): Promise<ToolUse> {
  const tool = tools.find(item => item.name === name);
  if (!tool) return { name, input, ok: false, result: { error: `There is no tool called ${name}.` } };
  const parsed = tool.input.safeParse(input ?? {});
  if (!parsed.success) {
    return { name, input, ok: false, result: { error: `Invalid input: ${z.prettifyError(parsed.error)}` } };
  }
  try {
    return { name, input: parsed.data, ok: true, result: await tool.run(parsed.data) };
  } catch (error) {
    if (error instanceof ToolError) return { name, input: parsed.data, ok: false, result: { error: error.message } };
    console.error(`AI tool ${name} failed`, error);
    return { name, input: parsed.data, ok: false, result: { error: "The tool failed. Answer without it, and say so." } };
  }
}

export const sumUsage = (a: { inputTokens: number; outputTokens: number }, b: { inputTokens: number; outputTokens: number }) => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
});

/** A problem with what the model asked for that it can fix (an unknown category): its message is sent back to it. */
export class ToolError extends Error {}
