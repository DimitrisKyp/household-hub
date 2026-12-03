import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { breachCountIn, passwordBreachCount } from "@/lib/breached-passwords";

const SHA1 = createHash("sha1").update("password123").digest("hex").toUpperCase();
const PREFIX = SHA1.slice(0, 5);
const SUFFIX = SHA1.slice(5);
// What the API answers for the prefix: our suffix among others, and padding at 0.
const RANGE = [`0018A45C4D1DEF81644B54AB7F969B88D65:1`, `${SUFFIX}:251682`, `00D4F6E8FA6EECAD2A3AA415EEC418D38EC:0`].join("\r\n");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("breachCountIn", () => {
  it("finds the suffix, in any case, and ignores padding", () => {
    expect(breachCountIn(RANGE, SUFFIX)).toBe(251682);
    expect(breachCountIn(RANGE, SUFFIX.toLowerCase())).toBe(251682);
    expect(breachCountIn(RANGE, "00D4F6E8FA6EECAD2A3AA415EEC418D38EC")).toBe(0);
    expect(breachCountIn(RANGE, "F".repeat(35))).toBe(0);
    expect(breachCountIn(`${SUFFIX}:lots`, SUFFIX)).toBe(0);
  });
});

describe("passwordBreachCount", () => {
  it("sends only the first 5 characters of the hash, padded", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(RANGE));
    vi.stubGlobal("fetch", fetchMock);
    expect(await passwordBreachCount("password123")).toBe(251682);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`https://api.pwnedpasswords.com/range/${PREFIX}`);
    expect(String(url)).not.toContain(SUFFIX);
    expect(new Headers(init?.headers).get("Add-Padding")).toBe("true");
  });

  it("fails open: an outage or error means 'unknown', not 'refuse'", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("busy", { status: 503 })),
    );
    expect(await passwordBreachCount("password123")).toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new DOMException("timed out", "TimeoutError"))),
    );
    expect(await passwordBreachCount("password123")).toBeNull();
  });

  it("can be turned off", async () => {
    vi.stubEnv("PASSWORD_BREACH_CHECK", "off");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await passwordBreachCount("password123")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
