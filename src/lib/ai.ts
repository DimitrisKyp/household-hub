// The Claude API client (Anthropic's SDK), for the AI features. Without ANTHROPIC_API_KEY they are
// switched off and hidden. The SDK also reads ANTHROPIC_BASE_URL, which the browser tests point
// at a stand-in (e2e/market-stub.mts), so they never call the real API.
import "server-only";
import Anthropic from "@anthropic-ai/sdk";

/** Whether the AI features are on (an API key is set). */
export const aiEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);

let client: Anthropic | undefined;

/** One client for the whole process: it keeps its connections open between requests. */
export function anthropic() {
  // The SDK retries rate limits, overloads and dropped connections twice by itself.
  client ??= new Anthropic({ timeout: 55_000 });
  return client;
}
