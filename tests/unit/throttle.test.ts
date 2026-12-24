import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { tooManyMessage } = await import("@/lib/throttle");

// The counting itself is SQL: e2e/production.spec.ts ("password guessing") tests it on a real database.
describe("attempt limits", () => {
  it("says how long to wait", () => {
    expect(tooManyMessage(1)).toBe("Too many attempts. Please wait 1 minute and try again.");
    expect(tooManyMessage(12)).toBe("Too many attempts. Please wait 12 minutes and try again.");
  });
});
