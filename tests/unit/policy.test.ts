import { describe, expect, it } from "vitest";
import { authorize, can, ForbiddenError, type Subject } from "@/lib/policy";

const HOME = "household-1";
const owner: Subject = { userId: "u-owner", householdId: HOME, role: "owner" };
const editor: Subject = { userId: "u-editor", householdId: HOME, role: "editor" };
const viewer: Subject = { userId: "u-viewer", householdId: HOME, role: "viewer" };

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
    expect(can(owner, "expense.delete", elsewhere)).toBe(false);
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

describe("authorize", () => {
  it("throws ForbiddenError when the policy says no, and passes silently when it says yes", () => {
    expect(() => authorize(viewer, "expense.create")).toThrow(ForbiddenError);
    expect(() => authorize(editor, "expense.create")).not.toThrow();
  });
});
