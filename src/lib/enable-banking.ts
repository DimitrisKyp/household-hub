// Enable Banking (https://enablebanking.com/docs/api/reference/): read-only access to bank accounts
// through PSD2, the EU rules that make banks share account data with the account holder's consent.
//
// Each household brings its own Enable Banking application (its id and RSA private key, saved
// encrypted in bank_credential: services/bank.ts), and every call here is made with that one. An
// application in "restricted" mode (free) only reads the accounts linked to it in the Control Panel.
// Every call is signed with a short JWT (RS256, `kid` = the application id): the key never leaves
// the server.
//
//   ENABLE_BANKING_API_URL  only for tests: a stand-in for the API (e2e/bank-stub.mts)
import "server-only";
import { createPrivateKey, createSign, type KeyObject } from "node:crypto";
import { isIP } from "node:net";

const TIMEOUT_MS = 20_000;

/** One household's application: what every call is signed with. */
export type EnableBankingApp = { appId: string; privateKeyPem: string };

/** A failed call. `code` is Enable Banking's error code (e.g. "EXPIRED_SESSION"), when it sent one. */
export class EnableBankingError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
  ) {
    super(message);
    this.name = "EnableBankingError";
  }

  /** The bank's consent ended (it ran out, or the account holder withdrew it): reconnect to go on. */
  get consentEnded() {
    return ["EXPIRED_SESSION", "REVOKED_SESSION", "CLOSED_SESSION", "INVALID_SESSION"].includes(this.code ?? "") || this.status === 401;
  }
}

// ── Signing ──────────────────────────────────────────────────────────────────

const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/** The key as a KeyObject, or throws if it isn't an RSA private key in PEM form. */
export function parsePrivateKey(pem: string) {
  const object = createPrivateKey(pem.replace(/\\n/g, "\n").trim());
  if (object.asymmetricKeyType !== "rsa") throw new Error("Not an RSA key");
  return object;
}

// Parsing a key takes a moment: keep the last few (one per household that's syncing).
const keys = new Map<string, KeyObject>();
function keyOf(app: EnableBankingApp) {
  let object = keys.get(app.privateKeyPem);
  if (!object) {
    if (keys.size > 50) keys.clear();
    object = parsePrivateKey(app.privateKeyPem);
    keys.set(app.privateKeyPem, object);
  }
  return object;
}

/** The bearer token for one call: valid for an hour (the API accepts at most a day). */
export function signToken(appId: string, signingKey: KeyObject, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ typ: "JWT", alg: "RS256", kid: appId }));
  const body = base64url(JSON.stringify({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat, exp: iat + 3600 }));
  const signature = createSign("RSA-SHA256").update(`${header}.${body}`).sign(signingKey);
  return `${header}.${body}.${base64url(signature)}`;
}

// ── Calls ────────────────────────────────────────────────────────────────────

/**
 * Who's asking, for the bank. With them, a request counts as made by the account holder (they
 * pressed "Sync now"); without them it's a background one, which banks limit to 4 a day.
 */
export type PsuHeaders = { ipAddress: string; userAgent: string };

/** The person's headers, or undefined without a real address (local development). */
export function psuHeaders(ipAddress: string, userAgent: string | null): PsuHeaders | undefined {
  return isIP(ipAddress) ? { ipAddress, userAgent: userAgent ?? "" } : undefined;
}

async function call<T>(
  app: EnableBankingApp,
  method: "GET" | "POST" | "DELETE",
  path: string,
  { body, psu }: { body?: unknown; psu?: PsuHeaders } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${signToken(app.appId, keyOf(app))}`,
    Accept: "application/json",
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (psu) {
    headers["Psu-Ip-Address"] = psu.ipAddress;
    headers["Psu-User-Agent"] = psu.userAgent;
  }
  const api = process.env.ENABLE_BANKING_API_URL || "https://api.enablebanking.com";
  const response = await fetch(`${api}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    const problem = (data ?? {}) as { error?: unknown; message?: unknown; detail?: unknown };
    const code = typeof problem.error === "string" ? problem.error : null;
    const message = typeof problem.message === "string" ? problem.message : response.statusText;
    throw new EnableBankingError(
      response.status,
      code,
      `Enable Banking ${method} ${path.split("?")[0]}: ${response.status} ${code ?? ""} ${message}`.trim(),
    );
  }
  return data as T;
}

// ── Types (only the fields the app reads) ────────────────────────────────────

export type Aspsp = {
  name: string;
  country: string;
  logo?: string;
  psu_types?: string[];
  /** Seconds. */
  maximum_consent_validity?: number;
  beta?: boolean;
};

export type Amount = { amount: string; currency: string };

export type SessionAccount = {
  uid: string;
  account_id?: { iban?: string | null } | null;
  name?: string | null;
  details?: string | null;
  product?: string | null;
  currency?: string | null;
  identification_hash?: string | null;
  cash_account_type?: string | null;
};

export type Session = {
  session_id: string;
  accounts: SessionAccount[];
  aspsp: { name: string; country: string };
  access: { valid_until: string };
};

export type Balance = { name?: string | null; balance_amount: Amount; balance_type: string; reference_date?: string | null };

export type BankTransactionData = {
  entry_reference?: string | null;
  transaction_id?: string | null;
  transaction_amount: Amount;
  credit_debit_indicator: "CRDT" | "DBIT";
  status: string;
  booking_date?: string | null;
  value_date?: string | null;
  transaction_date?: string | null;
  remittance_information?: string[] | null;
  creditor?: { name?: string | null } | null;
  debtor?: { name?: string | null } | null;
  bank_transaction_code?: { description?: string | null } | null;
  note?: string | null;
};

export type Application = {
  name: string;
  /** "PRODUCTION" or "SANDBOX". */
  environment?: string;
  active?: boolean;
  redirect_urls?: string[];
};

// ── Endpoints ────────────────────────────────────────────────────────────────

/** The application the key belongs to: checks a household's details before they're saved. */
export function getApplication(app: EnableBankingApp) {
  return call<Application>(app, "GET", "/application");
}

/** The banks of one country that serve personal accounts. */
export async function listAspsps(app: EnableBankingApp, country: string) {
  const data = await call<{ aspsps: Aspsp[] }>(app, "GET", `/aspsps?country=${encodeURIComponent(country)}&psu_type=personal&service=AIS`);
  return data.aspsps;
}

/** Starts a consent: the address of the bank's login page. The bank sends the person back to `redirectUrl`. */
export async function startAuthorization(
  app: EnableBankingApp,
  input: {
    aspsp: { name: string; country: string };
    validUntil: Date;
    state: string;
    redirectUrl: string;
    language: string;
  },
) {
  return call<{ url: string; authorization_id: string }>(app, "POST", "/auth", {
    body: {
      access: { valid_until: input.validUntil.toISOString() },
      aspsp: input.aspsp,
      state: input.state,
      redirect_url: input.redirectUrl,
      psu_type: "personal",
      language: input.language,
    },
  });
}

/** Turns the code the bank sent back into a session with its accounts. */
export function createSession(app: EnableBankingApp, code: string) {
  return call<Session>(app, "POST", "/sessions", { body: { code } });
}

/** Ends a session; the bank's consent is closed too where the bank allows it. */
export async function deleteSession(app: EnableBankingApp, sessionId: string) {
  await call(app, "DELETE", `/sessions/${encodeURIComponent(sessionId)}`);
}

export async function getBalances(app: EnableBankingApp, accountUid: string, psu?: PsuHeaders) {
  const data = await call<{ balances: Balance[] }>(app, "GET", `/accounts/${encodeURIComponent(accountUid)}/balances`, { psu });
  return data.balances;
}

/** Booked transactions from `dateFrom` (inclusive, "YYYY-MM-DD"), every page. */
export async function getTransactions(app: EnableBankingApp, accountUid: string, dateFrom: string, psu?: PsuHeaders) {
  const all: BankTransactionData[] = [];
  let continuationKey: string | null = null;
  // A safety net against a bank that never stops sending pages.
  for (let page = 0; page < 50; page++) {
    const query = new URLSearchParams({ date_from: dateFrom, transaction_status: "BOOK" });
    if (continuationKey) query.set("continuation_key", continuationKey);
    // Each page needs the key from the one before.
    // eslint-disable-next-line no-await-in-loop
    const data: { transactions?: BankTransactionData[]; continuation_key?: string | null } = await call(
      app,
      "GET",
      `/accounts/${encodeURIComponent(accountUid)}/transactions?${query}`,
      { psu },
    );
    all.push(...(data.transactions ?? []));
    continuationKey = data.continuation_key ?? null;
    if (!continuationKey) break;
  }
  return all;
}
