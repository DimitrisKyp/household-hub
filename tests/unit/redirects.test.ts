import { describe, expect, it } from "vitest";
import { safeRedirectPath, verificationCallbackPath } from "@/lib/redirects";

/** Where a browser would really go if sent to `path` from this site. */
const landsOn = (path: string) => new URL(path, "https://nestestia.com").host;

describe("safeRedirectPath", () => {
  it("keeps paths on this site, with their query and hash", () => {
    expect(safeRedirectPath("/budget")).toBe("/budget");
    expect(safeRedirectPath("/transactions?page=2#top")).toBe("/transactions?page=2#top");
  });

  it.each([
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    // Browsers drop tabs and newlines from URLs: these become "//evil.com".
    "/\t/evil.com",
    "/\n/evil.com",
    "/\r\n/evil.com",
    "\t//evil.com",
    "javascript:alert(1)",
    "budget",
  ])("never sends anyone off the site: %j", input => {
    const result = safeRedirectPath(input);
    expect(result).toBe("/");
    expect(landsOn(result)).toBe("nestestia.com");
  });

  it("returns the normalized path, so what was checked is what's sent", () => {
    expect(safeRedirectPath("/a/../goals")).toBe("/goals");
    // An encoded tab stays encoded: a harmless path on this site.
    expect(landsOn(safeRedirectPath("/%09/evil.com"))).toBe("nestestia.com");
  });

  it("falls back to the home page for anything that isn't a string", () => {
    expect(safeRedirectPath(null)).toBe("/");
    expect(safeRedirectPath(undefined)).toBe("/");
    expect(safeRedirectPath(42)).toBe("/");
  });
});

describe("verificationCallbackPath", () => {
  it("carries only safe paths through the confirmation email", () => {
    expect(verificationCallbackPath("/goals")).toBe("/email-verified?next=%2Fgoals");
    expect(verificationCallbackPath("/\t/evil.com")).toBe("/email-verified");
  });
});
