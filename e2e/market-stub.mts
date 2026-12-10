// Stand-in for the news feed, the exchange-rate API, Have I Been Pwned's Pwned Passwords API and the
// language model APIs (the AI month summary, e2e/ai-stub.mts) and Enable Banking (e2e/bank-stub.mts) during browser tests, so the tests
// never depend on the internet or spend money. `POST /__mode/<ok|empty|fail>` switches how it
// answers; `POST /__gemini/<step,step>` how the next Gemini requests are answered (GeminiScript).
import { createHash } from "node:crypto";
import http from "node:http";
import { handleClaude, handleGemini, scriptGemini, type GeminiScript } from "./ai-stub.mts";
import { handleBank } from "./bank-stub.mts";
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
  const geminiSteps = /^\/__gemini\/([a-z,]*)$/.exec(url.pathname);
  if (request.method === "POST" && geminiSteps) {
    scriptGemini(geminiSteps[1].split(",").filter(Boolean) as GeminiScript);
    return send(200, "text/plain", geminiSteps[1]);
  }
  if (url.pathname === "/health") return send(200, "text/plain", "ok");
  if (mode === "fail") return send(503, "text/plain", "unavailable");

  if (handleGemini(request, response, url) || handleClaude(request, response, url) || handleBank(request, response, url)) return;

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
