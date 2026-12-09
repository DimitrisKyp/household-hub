// Claude through Anthropic's SDK (ANTHROPIC_API_KEY). The SDK also reads ANTHROPIC_BASE_URL, which
// the tests point at a stand-in, and retries rate limits, overloads and dropped connections twice.
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { jsonSchema, runTool, sumUsage } from "./tools";
import { AiError, type AiModel, type AiUsage, type ChatAnswer } from "./types";

const MODEL = "claude-haiku-5-5";

let client: Anthropic | undefined;
// One client for the whole process: it keeps its connections open between requests.
const anthropic = () => (client ??= new Anthropic({ timeout: 55_000 }));

/** The SDK's errors as the app's: "busy" is worth trying again soon. */
function aiError(error: unknown): unknown {
  if (error instanceof Anthropic.APIUserAbortError) return error;
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError) {
    return new AiError("busy", error.status, { cause: error });
  }
  // Includes a wrong or missing key (401), bad requests (400) and timeouts.
  if (error instanceof Anthropic.APIError) return new AiError("failed", error.status ?? null, { cause: error });
  return error;
}

export const anthropicModel: AiModel = {
  provider: "anthropic",
  model: MODEL,
  label: "Claude Haiku 5.5",
  async generate({ system, prompt, schema, signal, onText }) {
    try {
      // Structured outputs: the API makes the answer follow the schema exactly, and the SDK parses
      // it (parsed_output) once it's complete. Streaming shows it while it's written.
      const answer = anthropic().messages.stream(
        {
          model: MODEL,
          // Room for its thinking plus the answer (about 1,000 tokens); a cap, not a target.
          max_tokens: 8000,
          // Thinking is on by default; "low" keeps it short: a quicker first word, fewer tokens.
          output_config: { effort: "low", format: zodOutputFormat(schema) },
          system,
          messages: [{ role: "user", content: prompt }],
        },
        { signal },
      );
      answer.on("text", onText);
      const message = await answer.finalMessage();
      const usage = { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens };

      if (message.stop_reason === "refusal") return { status: "refused", reason: message.stop_details?.category ?? null, usage };
      if (message.stop_reason !== "end_turn" || message.parsed_output == null) {
        return { status: "incomplete", reason: message.stop_reason, usage };
      }
      return { status: "done", output: message.parsed_output, usage };
    } catch (error) {
      throw aiError(error);
    }
  },

  // The tool loop: ask; if the answer stops to call tools, run them, send the results back as the
  // next user message, and ask again; until it answers in text, or the last step (no tools) makes it.
  async chat({ system, history, tools, maxSteps, signal, onText, onTool }) {
    const definitions: Anthropic.Tool[] = tools.map(tool => ({
      name: tool.name,
      description: tool.description,
      input_schema: jsonSchema(tool.input) as Anthropic.Tool.InputSchema,
    }));
    const messages: Anthropic.MessageParam[] = history.map(turn => ({ role: turn.role, content: turn.text }));
    let usage: AiUsage = { inputTokens: 0, outputTokens: 0 };
    let text = "";

    for (let step = 1; ; step++) {
      let message: Anthropic.Message;
      try {
        const answer = anthropic().messages.stream(
          {
            model: MODEL,
            max_tokens: 8000,
            output_config: { effort: "low" },
            system,
            tools: definitions,
            // The last step may not call tools: it has to answer with what it has.
            tool_choice: step < maxSteps ? { type: "auto" } : { type: "none" },
            messages,
          },
          { signal },
        );
        answer.on("text", piece => {
          text += piece;
          onText(piece);
        });
        // A request waits for the tool results of the one before: that's the loop.
        // eslint-disable-next-line no-await-in-loop
        message = await answer.finalMessage();
      } catch (error) {
        throw aiError(error);
      }
      usage = sumUsage(usage, { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens });

      if (message.stop_reason === "refusal") {
        return { status: "refused", reason: message.stop_details?.category ?? null, steps: step, usage } satisfies ChatAnswer;
      }
      const calls = message.content.filter((block): block is Anthropic.ToolUseBlock => block.type === "tool_use");
      if (message.stop_reason !== "tool_use" || !calls.length || step >= maxSteps) {
        if (message.stop_reason === "end_turn") return { status: "done", text, steps: step, usage };
        return { status: "incomplete", reason: message.stop_reason, text, steps: step, usage };
      }

      // All of this answer's calls run together, and all their results go back in one message.
      // eslint-disable-next-line no-await-in-loop
      const uses = await Promise.all(calls.map(call => runTool(tools, call.name, call.input)));
      uses.forEach(onTool);
      // The whole answer goes back as it came (its thinking too): the API expects it unchanged.
      messages.push({ role: "assistant", content: message.content });
      messages.push({
        role: "user",
        content: calls.map((call, index) => ({
          type: "tool_result" as const,
          tool_use_id: call.id,
          content: JSON.stringify(uses[index].result),
          is_error: !uses[index].ok,
        })),
      });
    }
  },
};
