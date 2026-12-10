import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authorize, can, firstExpenseDay, firstOpenDay, ForbiddenError, isMonthOpen, type Subject } from "@/lib/policy";

const HOME = "household-1";
const owner: Subject = { userId: "u-owner", householdId: HOME, role: "owner", timezone: "Europe/Athens" };
const editor: Subject = { userId: "u-editor", householdId: HOME, role: "editor", timezone: "Europe/Athens" };
const viewer: Subject = { userId: "u-viewer", householdId: HOME, role: "viewer", timezone: "Europe/Athens" };

describe("policy: roles", () => {
  it("lets everyone read, owners and editors change money data, and only owners manage", () => {
    for (const subject of [owner, editor, viewer]) expect(can(subject, "household.read")).toBe(true);
    expect(can(editor, "expense.create")).toBe(true);
    expect(can(viewer, "expense.create")).toBe(false);
    expect(can(viewer, "goal.manage")).toBe(false);
    expect(can(editor, "member.manage")).toBe(false);
    expect(can(owner, "member.manage")).toBe(true);
    expect(can(editor, "household.update")).toBe(false);
    expect(can(owner, "household.update")).toBe(true);
  });

  it("lets owners and editors export the household's data, not viewers", () => {
    expect(can(owner, "household.export")).toBe(true);
    expect(can(editor, "household.export")).toBe(true);
    expect(can(viewer, "household.export")).toBe(false);
  });

  it("lets owners and editors have a month summarized, not viewers", () => {
    expect(can(owner, "insights.summarize")).toBe(true);
    expect(can(editor, "insights.summarize")).toBe(true);
    expect(can(viewer, "insights.summarize")).toBe(false);
  });

  it("lets every member ask the AI assistant, since it only reads what they can see", () => {
    expect(can(owner, "assistant.ask")).toBe(true);
    expect(can(editor, "assistant.ask")).toBe(true);
    expect(can(viewer, "assistant.ask")).toBe(true);
  });

  it("lets only the owner connect or remove a bank, and owners and editors sync it", () => {
    expect(can(owner, "bank.manage")).toBe(true);
    expect(can(editor, "bank.manage")).toBe(false);
    expect(can(viewer, "bank.manage")).toBe(false);
    expect(can(owner, "bank.sync")).toBe(true);
    expect(can(editor, "bank.sync")).toBe(true);
    expect(can(viewer, "bank.sync")).toBe(false);
  });

  it("denies when there is no subject, or the action is unknown", () => {
    expect(can(null, "household.read")).toBe(false);
    expect(can(undefined, "household.read")).toBe(false);
    // @ts-expect-error -- checks the runtime guard for an action TypeScript would reject
    expect(can(owner, "no.such.action")).toBe(false);
  });
});

describe("policy: tenant isolation", () => {
  it("never allows acting on another household's data, whatever the role", () => {
    const elsewhere = { householdId: "household-2" };
    expect(can(owner, "household.read", elsewhere)).toBe(false);
    expect(
      can(owner, "expense.delete", { ...elsewhere, createdByUserId: owner.userId, createdAt: new Date(), spentOn: "2026-12-01" }),
    ).toBe(false);
    expect(can(owner, "member.remove", { ...elsewhere, userId: "u-x", role: "viewer" })).toBe(false);
  });
});

describe("policy: resource attributes", () => {
  it("never lets the owner row be changed or removed, nor the owner act on themselves", () => {
    const ownerRow = { householdId: HOME, userId: owner.userId, role: "owner" as const };
    expect(can(owner, "member.remove", ownerRow)).toBe(false);
    expect(can(owner, "member.changeRole", { ...ownerRow, newRole: "viewer" })).toBe(false);
    expect(can(owner, "member.remove", { householdId: HOME, userId: editor.userId, role: "editor" })).toBe(true);
  });

  it("never hands out ownership by invite or role change", () => {
    expect(can(owner, "member.invite", { householdId: HOME, role: "editor" })).toBe(true);
    expect(can(owner, "member.invite", { householdId: HOME, role: "owner" })).toBe(false);
    const editorRow = { householdId: HOME, userId: editor.userId, role: "editor" as const };
    expect(can(owner, "member.changeRole", { ...editorRow, newRole: "viewer" })).toBe(true);
    expect(can(owner, "member.changeRole", { ...editorRow, newRole: "owner" })).toBe(false);
  });

  it("only assigns tasks to members who can act on them", () => {
    expect(can(editor, "task.assignTo", { householdId: HOME, role: "owner" })).toBe(true);
    expect(can(editor, "task.assignTo", { householdId: HOME, role: "viewer" })).toBe(false);
    // A viewer can't assign anything, even to an editor.
    expect(can(viewer, "task.assignTo", { householdId: HOME, role: "editor" })).toBe(false);
  });

  it("lets each person read only their own notifications, viewers included", () => {
    expect(can(viewer, "notification.read", { householdId: HOME, userId: viewer.userId })).toBe(true);
    expect(can(owner, "notification.read", { householdId: HOME, userId: viewer.userId })).toBe(false);
  });
});

describe("policy: dates and who added it (environment + resource attributes)", () => {
  // 3 December 2026, midday in Athens. November and December are open; October is closed.
  const NOW = new Date("2026-12-03T10:00:00Z");
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);
  const expense = (createdByUserId: string | null, createdAt: Date, spentOn = "2026-11-20") => ({
    householdId: HOME,
    createdByUserId,
    createdAt,
    spentOn,
  });

  it("keeps a month open until the end of the month after it", () => {
    expect(isMonthOpen("2026-12-01", "2026-12-03")).toBe(true);
    expect(isMonthOpen("2026-11-01", "2026-12-31")).toBe(true);
    expect(isMonthOpen("2026-10-31", "2026-12-01")).toBe(false);
    // Across the new year: in January, December is still open, November isn't.
    expect(isMonthOpen("2026-12-15", "2027-01-31")).toBe(true);
    expect(isMonthOpen("2026-11-30", "2027-01-01")).toBe(false);
    expect(firstOpenDay("2027-01-10")).toBe("2026-12-01");
  });

  it("lets editors add expenses only in open months, and the owner in any", () => {
    const on = (spentOn: string) => ({ householdId: HOME, spentOn });
    expect(can(editor, "expense.createOn", on("2026-11-01"))).toBe(true);
    expect(can(editor, "expense.createOn", on("2026-10-31"))).toBe(false);
    expect(can(owner, "expense.createOn", on("2025-01-01"))).toBe(true);
    expect(can(viewer, "expense.createOn", on("2026-12-03"))).toBe(false);
  });

  it("uses the household's calendar, not the server's", () => {
    // 31 Dec 23:30 UTC is already 1 January in Athens: there, November has just closed.
    vi.setSystemTime(new Date("2026-12-31T23:30:00Z"));
    const nov = { householdId: HOME, spentOn: "2026-11-30" };
    expect(can(editor, "expense.createOn", nov)).toBe(false);
    expect(can({ ...editor, timezone: "UTC" }, "expense.createOn", nov)).toBe(true);
  });

  it("lets editors delete what they added, or anyone's in its first 24 hours", () => {
    expect(can(editor, "expense.delete", expense(editor.userId, hoursAgo(24 * 30)))).toBe(true);
    expect(can(editor, "expense.delete", expense(owner.userId, hoursAgo(23)))).toBe(true);
    expect(can(editor, "expense.delete", expense(owner.userId, hoursAgo(24)))).toBe(false);
    // Added by someone who has since left (the column was set to null): only within the window.
    expect(can(editor, "expense.delete", expense(null, hoursAgo(48)))).toBe(false);
    expect(can(viewer, "expense.delete", expense(viewer.userId, hoursAgo(1)))).toBe(false);
  });

  it("closes deletes with the month, for editors only", () => {
    const october = expense(editor.userId, hoursAgo(1), "2026-10-15");
    expect(can(editor, "expense.delete", october)).toBe(false);
    expect(can(owner, "expense.delete", october)).toBe(true);
    expect(can(owner, "expense.delete", expense(editor.userId, hoursAgo(24 * 365), "2025-06-01"))).toBe(true);
  });

  it("lets the same people change an expense as may delete it", () => {
    const cases = [
      [editor, expense(editor.userId, hoursAgo(24 * 30))],
      [editor, expense(owner.userId, hoursAgo(23))],
      [editor, expense(owner.userId, hoursAgo(24))],
      [editor, expense(editor.userId, hoursAgo(1), "2026-10-15")],
      [owner, expense(editor.userId, hoursAgo(24 * 365), "2025-06-01")],
      [viewer, expense(viewer.userId, hoursAgo(1))],
    ] as const;
    for (const [subject, item] of cases) {
      expect(can(subject, "expense.update", item)).toBe(can(subject, "expense.delete", item));
    }
    expect(can(editor, "expense.update", expense(owner.userId, hoursAgo(24)))).toBe(false);
    expect(can(owner, "expense.update", expense(editor.userId, hoursAgo(24 * 365), "2025-06-01"))).toBe(true);
  });

  it("gives date pickers the first open day for editors, and no limit for the owner", () => {
    expect(firstExpenseDay(editor, "2026-12-03")).toBe("2026-11-01");
    expect(firstExpenseDay(owner, "2026-12-03")).toBeNull();
  });

  it("lets only a goal's owner (or the household owner) take money out", () => {
    expect(can(editor, "goal.withdraw", { householdId: HOME, ownerUserId: editor.userId })).toBe(true);
    expect(can(editor, "goal.withdraw", { householdId: HOME, ownerUserId: owner.userId })).toBe(false);
    expect(can(editor, "goal.withdraw", { householdId: HOME, ownerUserId: null })).toBe(false);
    expect(can(owner, "goal.withdraw", { householdId: HOME, ownerUserId: editor.userId })).toBe(true);
    expect(can(viewer, "goal.withdraw", { householdId: HOME, ownerUserId: viewer.userId })).toBe(false);
  });
});

describe("authorize", () => {
  it("throws ForbiddenError when the policy says no, and passes silently when it says yes", () => {
    expect(() => authorize(viewer, "expense.create")).toThrow(ForbiddenError);
    expect(() => authorize(editor, "expense.create")).not.toThrow();
  });
});
