import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, createNonce } from "@/lib/csp";

const directives = (policy: string) => Object.fromEntries(policy.split("; ").map(part => [part.split(" ")[0], part]));

describe("contentSecurityPolicy", () => {
  it("only runs scripts with this request's nonce, and never eval in production", () => {
    const policy = directives(contentSecurityPolicy("abc123"));
    expect(policy["script-src"]).toBe("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(policy["script-src"]).not.toContain("unsafe");
    expect(policy["style-src"]).not.toContain("unsafe-inline");
    expect(policy["frame-ancestors"]).toBe("frame-ancestors 'none'");
    expect(policy["object-src"]).toBe("object-src 'none'");
    expect(policy["worker-src"]).toBe("worker-src 'self'");
    expect(policy["upgrade-insecure-requests"]).toBeDefined();
  });

  it("allows eval and inline styles in development only (React's error overlay, hot reload)", () => {
    const policy = directives(contentSecurityPolicy("abc123", { dev: true }));
    expect(policy["script-src"]).toContain("'unsafe-eval'");
    // With a nonce in the list, browsers would ignore 'unsafe-inline' and block hot reloading's styles.
    expect(policy["style-src"]).toBe("style-src 'self' 'unsafe-inline'");
    expect(policy["upgrade-insecure-requests"]).toBeUndefined();
  });
});

describe("createNonce", () => {
  it("is different every time and long enough not to guess", () => {
    const nonces = new Set(Array.from({ length: 100 }, createNonce));
    expect(nonces.size).toBe(100);
    expect(atob([...nonces][0])).toHaveLength(16);
  });
});
