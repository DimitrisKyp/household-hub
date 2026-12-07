// Stand-in for the news feed, the exchange-rate API, Have I Been Pwned's Pwned Passwords API and the
// Claude API (the AI month summary) during browser tests, so the tests never depend on the internet
// or spend money. `POST /__mode/<ok|empty|fail>` switches how it answers.
import { createHash } from "node:crypto";
import http from "node:http";
import { MARKET_STUB_PORT } from "./env.mts";

let mode = "ok";

const FEED = `<?xml version="1.0"?><rss version="2.0"><channel><title>Stub</title>
<item><title><![CDATA[Energy bills to rise in January]]></title><description><![CDATA[Typical household bills go up.]]></description>
<link>https://example.com/news/energy</link><pubDate>Wed, 18 Nov 2026 13:17:06 GMT</pubDate></item>
<item><title>Savings rates hold &amp; mortgages ease</title><description>Lenders trim fixed rates.</description>
<link>https://example.com/news/rates</link><pubDate>Wed, 18 Nov 2026 11:00:00 GMT</pubDate></item>
</channel></rss>`;
const EMPTY_FEED = `<?xml version="1.0"?><rss version="2.0"><channel><title>Stub</title></channel></rss>`;

// One unit of the base currency, as the Frankfurter API answers.
type RateTable = Record<string, number>;
const LATEST: RateTable = { EUR: 1, USD: 1.0989, GBP: 0.83305, CHF: 0.9233, JPY: 175.05 };
const WEEK_AGO: RateTable = { EUR: 1, USD: 1.1127, GBP: 0.83618, CHF: 0.9233, JPY: 172.4 };

function rates(table: RateTable, base: string, symbols: string[], date: string) {
  const per = table[base];
  return {
    amount: 1,
    base,
    date,
    rates: Object.fromEntries(symbols.filter(code => table[code]).map(code => [code, Math.round((table[code] / per) * 1e5) / 1e5])),
  };
}

/** Passwords the fake Pwned Passwords API knows as breached (e2e/password-breach.spec.ts). */
const BREACHED_PASSWORDS = ["password123"];
const sha1 = (text: string) => createHash("sha1").update(text).digest("hex").toUpperCase();

/** Like the real API with Add-Padding: the matching suffixes with their counts, plus fake ones at 0. */
function pwnedRange(prefix: string) {
  const lines = BREACHED_PASSWORDS.map(sha1)
    .filter(hash => hash.startsWith(prefix))
    .map(hash => `${hash.slice(5)}:${2_000_000}`);
  for (let i = 0; i < 5; i++) lines.push(`${sha1(`padding-${prefix}-${i}`).slice(5)}:0`);
  return lines.join("\r\n");
}

// ── Claude Messages API (POST /v1/messages) ─────────────────────────────────

/** The month summary the fake model writes. "e999" is a made-up reference the app must drop. */
const STUB_SUMMARY = {
  headline: "Groceries ran over this month.",
  summary: "You spent more than usual, mostly on groceries, which went past their limit.",
  flags: [
    { severity: "info", title: "New spending on transport", detail: "Transport had no spending in the months before.", refs: [] },
    { severity: "alert", title: "Groceries over the limit", detail: "Groceries came to 700 against a limit of 650.", refs: ["c1", "e999"] },
  ],
};

/** The request must look like what the app sends: anything else is a 400, like the real API. */
function checkMessagesRequest(body: Record<string, unknown>) {
  const format = (body.output_config as { format?: { type?: string } } | undefined)?.format;
  if (body.model !== "claude-haiku-5-5") return "unexpected model";
  if (format?.type !== "json_schema") return "expected structured outputs";
  if (body.stream !== true) return "expected a streaming request";
  if ("temperature" in body) return "temperature is not supported on this model";
  return null;
}

/** Answers like the streaming Messages API: server-sent events, the JSON answer in small pieces. */
function streamMessage(response: http.ServerResponse) {
  const event = (type: string, data: object) => `event: ${type}
data: ${JSON.stringify({ type, ...data })}

`;
  const text = JSON.stringify(STUB_SUMMARY);
  const pieces = text.match(/.{1,12}/gs) ?? [];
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
  for (const piece of pieces) response.write(event("content_block_delta", { index: 0, delta: { type: "text_delta", text: piece } }));
  response.write(event("content_block_stop", { index: 0 }));
  response.write(event("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 180 } }));
  response.end(event("message_stop", {}));
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://stub");
  const send = (status: number, type: string, body: string) => {
    response.writeHead(status, { "Content-Type": type });
    response.end(body);
  };

  const switchTo = /^\/__mode\/(ok|empty|fail)$/.exec(url.pathname);
  if (request.method === "POST" && switchTo) {
    mode = switchTo[1];
    return send(200, "text/plain", mode);
  }
  if (url.pathname === "/health") return send(200, "text/plain", "ok");
  if (mode === "fail") return send(503, "text/plain", "unavailable");

  if (request.method === "POST" && url.pathname === "/v1/messages") {
    let raw = "";
    request.on("data", chunk => (raw += chunk));
    request.on("end", () => {
      const problem = checkMessagesRequest(JSON.parse(raw));
      if (problem)
        return send(400, "application/json", JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: problem } }));
      streamMessage(response);
    });
    return;
  }

  const range = /^\/pwned\/range\/([0-9A-F]{5})$/i.exec(url.pathname);
  if (range) return send(200, "text/plain", pwnedRange(range[1].toUpperCase()));
  if (url.pathname === "/news.xml") return send(200, "application/rss+xml", mode === "empty" ? EMPTY_FEED : FEED);
  const ratesPath = /^\/rates\/(latest|\d{4}-\d{2}-\d{2})$/.exec(url.pathname);
  if (ratesPath) {
    const base = url.searchParams.get("base");
    if (!base || !LATEST[base]) return send(404, "application/json", JSON.stringify({ message: "not found" }));
    const symbols = (url.searchParams.get("symbols") ?? "").split(",");
    const body = ratesPath[1] === "latest" ? rates(LATEST, base, symbols, "2026-11-17") : rates(WEEK_AGO, base, symbols, ratesPath[1]);
    return send(200, "application/json", JSON.stringify(body));
  }
  send(404, "text/plain", "not found");
});

server.listen(MARKET_STUB_PORT, () => console.log(`market stub on ${MARKET_STUB_PORT}`));
