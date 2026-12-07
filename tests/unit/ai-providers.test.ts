// The two language model providers (src/lib/ai), talking to the stand-ins the browser tests use
// (e2e/ai-stub.mts) on a local port: what each does with a normal answer, and Gemini's error paths.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AiError, aiModel } from "@/lib/ai";
import { anthropicModel } from "@/lib/ai/anthropic";
import { geminiModel } from "@/lib/ai/gemini";
import { summaryOutputSchema, SYSTEM_PROMPT } from "@/lib/month-summary";
import { handleClaude, handleGemini, scriptGemini, STUB_SUMMARY } from "../../e2e/ai-stub.mts";

vi.mock("server-only", () => ({}));

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://stub");
  if (handleGemini(request, response, url) || handleClaude(request, response, url)) return;
  response.writeHead(404).end();
});
let stubUrl = "";

beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  stubUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise(resolve => server.close(resolve)));

beforeEach(() => {
  scriptGemini([]);
  vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
  vi.stubEnv("GEMINI_BASE_URL", stubUrl);
  vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
  vi.stubEnv("ANTHROPIC_BASE_URL", stubUrl);
  vi.stubEnv("AI_PROVIDER", "");
});
afterEach(() => vi.unstubAllEnvs());

/** Asks `model` for a summary; the answer and the text that streamed in. */
async function ask(model = geminiModel, signal = new AbortController().signal) {
  let streamed = "";
  const answer = await model.generate({
    system: SYSTEM_PROMPT,
    prompt: "<household_data>…</household_data>",
    schema: summaryOutputSchema,
    signal,
    onText: text => (streamed += text),
  });
  return { answer, streamed };
}

describe("aiModel", () => {
  it("uses Gemini when its key is set, Claude otherwise, and nothing without a key", () => {
    expect(aiModel()?.provider).toBe("gemini");
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(aiModel()?.provider).toBe("anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(aiModel()).toBeNull();
  });

  it("follows AI_PROVIDER when that provider has a key", () => {
    vi.stubEnv("AI_PROVIDER", "anthropic");
    expect(aiModel()?.provider).toBe("anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(aiModel()?.provider).toBe("gemini");
  });
});

describe("Gemini", () => {
  it("streams the answer and checks it against the schema", async () => {
    const { answer, streamed } = await ask();
    expect(streamed).toBe(JSON.stringify(STUB_SUMMARY));
    expect(answer).toEqual({ status: "done", output: STUB_SUMMARY, usage: { inputTokens: 1200, outputTokens: 180 } });
  });

  it("tries again when the model is overloaded, up to twice", async () => {
    scriptGemini(["overloaded", "overloaded"]);
    expect((await ask()).answer.status).toBe("done");

    scriptGemini(["overloaded", "overloaded", "overloaded"]);
    await expect(ask()).rejects.toMatchObject({ name: "AiError", kind: "busy", status: 503 });
  });

  it("calls a used-up free quota busy, without trying again", async () => {
    scriptGemini(["quota"]);
    const error = await ask().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AiError);
    expect(error).toMatchObject({ kind: "busy", status: 429 });
  });

  it("tells a refusal and a cut-off answer apart from a finished one", async () => {
    scriptGemini(["blocked"]);
    expect((await ask()).answer).toMatchObject({ status: "refused", reason: "SAFETY" });
    scriptGemini(["cut"]);
    expect((await ask()).answer).toMatchObject({ status: "incomplete", reason: "MAX_TOKENS" });
  });

  it("calls a rejected request (a missing key) a failure on our side", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    await expect(ask()).rejects.toMatchObject({ name: "AiError", kind: "failed", status: 400 });
  });

  it("calls a connection that never got through a failure, not busy", async () => {
    vi.stubEnv("GEMINI_BASE_URL", "http://127.0.0.1:1"); // nothing listens there
    await expect(ask()).rejects.toMatchObject({ name: "AiError", kind: "failed", status: null });
  });

  it("stops when the reader leaves, without calling it an AI error", async () => {
    const error = await ask(geminiModel, AbortSignal.abort()).catch((caught: unknown) => caught);
    expect(error).not.toBeInstanceOf(AiError);
  });
});

describe("Claude", () => {
  it("streams the answer and gives the SDK's parsed version", async () => {
    const { answer, streamed } = await ask(anthropicModel);
    expect(streamed).toBe(JSON.stringify(STUB_SUMMARY));
    expect(answer).toEqual({ status: "done", output: STUB_SUMMARY, usage: { inputTokens: 1200, outputTokens: 180 } });
  });
});
