import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { consentEnd, consentState, maskIban, pickBalance, readBankTransactions, syncStart, totalBalances } from "@/lib/bank-sync";
import type { BankTransactionData } from "@/lib/enable-banking";

vi.mock("server-only", () => ({}));
const { signToken } = await import("@/lib/enable-banking");
const { stateMatches, bankStateCookie } = await import("@/lib/bank-cookie");

const DAY = 86_400_000;

const tx = (change: Partial<BankTransactionData> = {}): BankTransactionData => ({
  entry_reference: null,
  transaction_amount: { amount: "12.50", currency: "EUR" },
  credit_debit_indicator: "DBIT",
  status: "BOOK",
  booking_date: "2026-12-03",
  remittance_information: ["CARD PURCHASE SKLAVENITIS XXXXXXXXXXXX1234"],
  ...change,
});

describe("readBankTransactions", () => {
  it("reads booked transactions like statement rows: date, cleaned description, positive amount, direction", () => {
    const [out, money] = readBankTransactions(
      [
        tx(),
        tx({ credit_debit_indicator: "CRDT", transaction_amount: { amount: "1500", currency: "EUR" }, remittance_information: ["SALARY"] }),
      ],
      "acct",
    );
    expect(out).toMatchObject({ date: "2026-12-03", description: "CARD PURCHASE SKLAVENITIS", amount: 12.5, direction: "out" });
    expect(money).toMatchObject({ amount: 1500, direction: "in" });
    expect(out.key).toMatch(/^[0-9a-f]{64}$/);
  });

  it("skips pending, zero and undated transactions, and takes the sign from the indicator", () => {
    const rows = readBankTransactions(
      [
        tx({ status: "PDNG" }),
        tx({ transaction_amount: { amount: "0.00", currency: "EUR" } }),
        tx({ booking_date: null, value_date: null, transaction_date: null }),
        tx({ transaction_amount: { amount: "-7.10", currency: "EUR" }, booking_date: null, value_date: "2026-12-04" }),
      ],
      "acct",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ date: "2026-12-04", amount: 7.1, direction: "out" });
  });

  it("falls back to the counterparty, then the bank's code, for the description", () => {
    const [named] = readBankTransactions([tx({ remittance_information: [], creditor: { name: "DEI" } })], "acct");
    const [coded] = readBankTransactions([tx({ remittance_information: null, bank_transaction_code: { description: "ATM" } })], "acct");
    expect(named.description).toBe("DEI");
    expect(coded.description).toBe("ATM");
  });

  it("gives the same keys at every sync, two identical payments two keys, and other accounts other keys", () => {
    const first = readBankTransactions([tx(), tx()], "acct");
    const again = readBankTransactions([tx(), tx()], "acct");
    const other = readBankTransactions([tx()], "other");
    expect(first.map(row => row.key)).toEqual(again.map(row => row.key));
    expect(first[0].key).not.toBe(first[1].key);
    expect(other[0].key).not.toBe(first[0].key);
  });

  it("uses the bank's entry reference when there is one, so an edited description keeps the key", () => {
    const [a] = readBankTransactions([tx({ entry_reference: "E1" })], "acct");
    const [b] = readBankTransactions([tx({ entry_reference: "E1", remittance_information: ["CHANGED"] })], "acct");
    expect(a.key).toBe(b.key);
  });
});

describe("pickBalance", () => {
  const balance = (type: string, amount: string) => ({ balance_type: type, balance_amount: { amount, currency: "EUR" } });

  it("prefers the available balance to the booked one", () => {
    expect(pickBalance([balance("CLBD", "100.00"), balance("ITAV", "80.55")])).toEqual({ amount: 80.55, currency: "EUR", type: "ITAV" });
  });

  it("keeps an overdraft negative, takes an unknown type over nothing, and returns null without any", () => {
    expect(pickBalance([balance("CLBD", "-20.10")])?.amount).toBe(-20.1);
    expect(pickBalance([balance("ODD", "5")])?.amount).toBe(5);
    expect(pickBalance([])).toBeNull();
  });
});

describe("consents", () => {
  const now = new Date("2026-12-10T12:00:00Z");

  it("asks for the bank's maximum, at most 180 days", () => {
    expect(consentEnd(90 * 86_400, now).getTime() - now.getTime()).toBe(90 * DAY);
    expect(consentEnd(365 * 86_400, now).getTime() - now.getTime()).toBe(180 * DAY);
    expect(consentEnd(undefined, now).getTime() - now.getTime()).toBe(180 * DAY);
  });

  it("asks to reconnect in the last two weeks, and after it ended or was withdrawn", () => {
    expect(consentState(new Date(now.getTime() + 30 * DAY), now)).toBe("active");
    expect(consentState(new Date(now.getTime() + 14 * DAY), now)).toBe("endingSoon");
    expect(consentState(new Date(now.getTime() - 1), now)).toBe("ended");
    expect(consentState(new Date(now.getTime() + 30 * DAY), now, true)).toBe("ended");
  });
});

describe("syncStart", () => {
  it("starts at the 1st of last month, then a week before the last sync, never in a closed month", () => {
    expect(syncStart(null, "2026-12-10")).toBe("2026-11-01");
    expect(syncStart("2026-12-09", "2026-12-10")).toBe("2026-12-02");
    expect(syncStart("2026-11-03", "2026-12-10")).toBe("2026-11-01");
  });
});

describe("display helpers", () => {
  it("masks an IBAN to its country and last four digits", () => {
    expect(maskIban("GR16 0110 1250 0000 0001 2300 695")).toBe("GR16 •••• 0695");
    expect(maskIban(null)).toBeNull();
  });

  it("adds balances up per currency, without float drift", () => {
    expect(
      totalBalances(
        [
          { balance: 0.1, currency: "EUR" },
          { balance: 0.2, currency: "EUR" },
          { balance: null, currency: "EUR" },
        ],
        "en",
      ),
    ).toBe("€0.30");
    expect(totalBalances([], "en")).toBe("");
  });
});

describe("Enable Banking token", () => {
  it("is an RS256 JWT for the API, signed with the app's key and valid for an hour", () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const token = signToken("app-123", privateKey, Date.parse("2026-12-10T12:00:00Z"));
    const [header, body, signature] = token.split(".");
    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({ typ: "JWT", alg: "RS256", kid: "app-123" });
    const claims = JSON.parse(Buffer.from(body, "base64url").toString());
    expect(claims).toMatchObject({ iss: "enablebanking.com", aud: "api.enablebanking.com" });
    expect(claims.exp - claims.iat).toBe(3600);
    expect(verify("RSA-SHA256", Buffer.from(`${header}.${body}`), publicKey, Buffer.from(signature, "base64url"))).toBe(true);
  });
});

describe("bank state cookie", () => {
  it("matches only the same state for the same household", () => {
    const cookie = bankStateCookie("abc", "h1");
    expect(stateMatches(cookie, "abc", "h1")).toBe(true);
    expect(stateMatches(cookie, "abd", "h1")).toBe(false);
    expect(stateMatches(cookie, "abc", "h2")).toBe(false);
    expect(stateMatches(undefined, "abc", "h1")).toBe(false);
    expect(stateMatches(cookie, null, "h1")).toBe(false);
  });
});
