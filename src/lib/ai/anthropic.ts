// Claude through Anthropic's SDK (ANTHROPIC_API_KEY). The SDK also reads ANTHROPIC_BASE_URL, which
// the tests point at a stand-in, and retries rate limits, overloads and dropped connections twice.
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { AiError, type AiModel } from "./types";

const MODEL = "claude-haiku-5-5";

let client: Anthropic | undefined;

export const anthropicModel: AiModel = {
  provider: "anthropic",
  model: MODEL,
  label: "Claude Haiku 5.5",
  async generate({ system, prompt, schema, signal, onText }) {
    // One client for the whole process: it keeps its connections open between requests.
    client ??= new Anthropic({ timeout: 55_000 });
    try {
      // Structured outputs: the API makes the answer follow the schema exactly, and the SDK parses
      // it (parsed_output) once it's complete. Streaming shows it while it's written.
      const answer = client.messages.stream(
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
      if (error instanceof Anthropic.APIUserAbortError) throw error;
      if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError) {
        throw new AiError("busy", error.status, { cause: error });
      }
      // Includes a wrong or missing key (401), bad requests (400) and timeouts.
      if (error instanceof Anthropic.APIError) throw new AiError("failed", error.status ?? null, { cause: error });
      throw error;
    }
  },
};
