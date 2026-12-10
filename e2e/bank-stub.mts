// Stand-in for the Enable Banking API (lib/enable-banking.ts) in the browser tests, served by
// e2e/market-stub.mts under /enablebanking. Any application id is accepted, except "e2e-wrong-app"
// (as if the key belonged to another application). One bank ("Alpha Bank") with one account: a balance,
// two payments and a salary dated today, and a payment last month. Its /auth "bank login" sends the browser straight back to
// the app's callback with a code, as a bank does after the person agrees.
import type http from "node:http";
import { BASE_URL } from "./env.mts";

export const BANK_STUB_PREFIX = "/enablebanking";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Athens" }).format(new Date());

const SESSION_ID = "e2e-session";
const ACCOUNT_UID = "e2e-account";

function readBody(request: http.IncomingMessage) {
  return new Promise<Record<string, unknown>>(resolve => {
    let body = "";
    request.on("data", chunk => (body += chunk));
    request.on("end", () => resolve(body ? (JSON.parse(body) as Record<string, unknown>) : {}));
  });
}

/** Answers Enable Banking requests; false for anything else. */
export function handleBank(request: http.IncomingMessage, response: http.ServerResponse, url: URL) {
  if (!url.pathname.startsWith(`${BANK_STUB_PREFIX}/`)) return false;
  const path = url.pathname.slice(BANK_STUB_PREFIX.length);
  const json = (status: number, body: unknown) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(body));
  };
  // Every call is signed: a JWT whose header names the app.
  const token = (request.headers.authorization ?? "").replace(/^Bearer /, "");
  if (token.split(".").length !== 3) {
    json(401, { message: "Unauthorized", error: "UNAUTHORIZED" });
    return true;
  }

  // The JWT's header names the application (kid).
  const kid = (() => {
    try {
      return (JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString()) as { kid?: string }).kid;
    } catch {
      return undefined;
    }
  })();
  if (kid === "e2e-wrong-app") {
    json(401, { message: "Unauthorized", error: "UNAUTHORIZED" });
    return true;
  }

  if (request.method === "GET" && path === "/application") {
    json(200, {
      name: "E2E Household App",
      environment: "PRODUCTION",
      active: true,
      redirect_urls: [`${BASE_URL}/api/bank/callback`],
    });
  } else if (request.method === "GET" && path === "/aspsps") {
    json(200, {
      aspsps: [
        { name: "Alpha Bank", country: "GR", psu_types: ["personal"], maximum_consent_validity: 180 * 86_400 },
        { name: "Piraeus Bank", country: "GR", psu_types: ["personal"], maximum_consent_validity: 90 * 86_400 },
      ],
    });
  } else if (request.method === "POST" && path === "/auth") {
    void readBody(request).then(body => {
      const back = new URL(String(body.redirect_url));
      back.searchParams.set("code", "e2e-code");
      back.searchParams.set("state", String(body.state));
      json(200, { url: back.toString(), authorization_id: "e2e-authorization" });
    });
  } else if (request.method === "POST" && path === "/sessions") {
    json(200, {
      session_id: SESSION_ID,
      aspsp: { name: "Alpha Bank", country: "GR" },
      access: { valid_until: new Date(Date.now() + 180 * 86_400_000).toISOString() },
      accounts: [
        {
          uid: ACCOUNT_UID,
          account_id: { iban: "GR1601101250000000012300695" },
          name: "Alpha Current",
          currency: "EUR",
          identification_hash: "e2e-account-hash",
        },
      ],
    });
  } else if (request.method === "DELETE" && path.startsWith("/sessions/")) {
    json(200, { message: "OK" });
  } else if (request.method === "GET" && path === `/accounts/${ACCOUNT_UID}/balances`) {
    json(200, {
      balances: [
        { balance_type: "CLBD", balance_amount: { amount: "1300.00", currency: "EUR" } },
        { balance_type: "ITAV", balance_amount: { amount: "1234.56", currency: "EUR" } },
      ],
    });
  } else if (request.method === "GET" && path === `/accounts/${ACCOUNT_UID}/transactions`) {
    const day = today();
    // The 15th of last month: listed only after "Show … from earlier months".
    const [year, month] = day.split("-").map(Number);
    const lastMonth = month === 1 ? `${year - 1}-12-15` : `${year}-${String(month - 1).padStart(2, "0")}-15`;
    const tx = (reference: string, indicator: "DBIT" | "CRDT", amount: string, text: string, date = day) => ({
      entry_reference: reference,
      credit_debit_indicator: indicator,
      status: "BOOK",
      booking_date: date,
      transaction_amount: { amount, currency: "EUR" },
      remittance_information: [text],
    });
    json(200, {
      transactions: [
        tx("r1", "DBIT", "42.00", "SUPERMARKET AB"),
        tx("r2", "DBIT", "500.00", "TRANSFER TO SAVINGS"),
        tx("r3", "CRDT", "1500.00", "SALARY"),
        tx("r4", "DBIT", "15.00", "BAKERY", lastMonth),
      ],
      continuation_key: null,
    });
  } else {
    json(404, { message: "Not found", error: "NOT_FOUND" });
  }
  return true;
}
