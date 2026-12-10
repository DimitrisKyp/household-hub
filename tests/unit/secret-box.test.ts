import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { isSecretBoxConfigured, open, seal } = await import("@/lib/secret-box");

const SECRET = "a-test-secret-that-is-long-enough-0123456789";

describe("secret box", () => {
  it("opens what it sealed, with a new random value each time", () => {
    const one = seal("-----BEGIN PRIVATE KEY-----", "bank-key", SECRET);
    const two = seal("-----BEGIN PRIVATE KEY-----", "bank-key", SECRET);
    expect(one).not.toBe(two);
    expect(one).toMatch(/^v1\./);
    expect(open(one, "bank-key", SECRET)).toBe("-----BEGIN PRIVATE KEY-----");
  });

  it("refuses another secret, another purpose, or a changed value", () => {
    const sealed = seal("secret", "bank-key", SECRET);
    expect(() => open(sealed, "bank-key", `${SECRET}x`)).toThrow();
    expect(() => open(sealed, "other", SECRET)).toThrow();
    const parts = sealed.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => open(parts.join("."), "bank-key", SECRET)).toThrow();
    expect(() => open("not-sealed", "bank-key", SECRET)).toThrow();
  });

  it("needs a secret of at least 32 characters", () => {
    expect(isSecretBoxConfigured("short")).toBe(false);
    expect(isSecretBoxConfigured(SECRET)).toBe(true);
    expect(() => seal("x", "bank-key", "short")).toThrow();
  });
});
