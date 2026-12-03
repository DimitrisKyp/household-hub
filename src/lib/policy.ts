// Attribute-based access control (ABAC): the single source of truth for who may do what.
//
// A decision looks at three sets of attributes:
// - subject: who is acting (their user id, household and role there),
// - resource: what they act on (its household, and whatever else a rule needs: who created it,
//   whose notification it is, the role of the member being changed...),
// - environment: the circumstances (the current time).
//
// Services call authorize() before reading or changing anything, so this is what actually protects
// the data. Pages call can() with the same rules to decide which buttons to show; hiding a button
// is only a convenience, never the protection.
//
// Pure: no database access, no framework imports. Services load the resource's attributes and pass
// them in, which keeps every rule easy to test and to read in one place.
import type { MemberRole } from "@/db/schema";

/** Who is acting: comes from the signed-in user's membership (lib/dal.ts). */
export type Subject = { userId: string; householdId: string; role: MemberRole };

/** The circumstances of a request. */
export type Environment = { now: Date };

/** Every resource belongs to exactly one household. */
type InHousehold = { householdId: string };

/**
 * Each action and the resource attributes its rule needs. Actions on the household as a whole
 * (e.g. "expense.create": adding one to it) only need its id; can() and authorize() default to
 * the subject's own household for those.
 */
export type PolicyResources = {
  "household.read": InHousehold;
  "household.update": InHousehold;
  /** Downloading all of the household's data as a file (the Excel report). */
  "household.export": InHousehold;
  "expense.create": InHousehold;
  "expense.delete": InHousehold;
  "category.manage": InHousehold;
  "recurring.manage": InHousehold;
  "asset.manage": InHousehold;
  "goal.manage": InHousehold;
  "bill.manage": InHousehold;
  "task.manage": InHousehold;
  /** Giving a task or a bill to a member: `role` is the role of the member it's given to. */
  "task.assignTo": InHousehold & { role: MemberRole };
  /** Seeing the members page controls: invites, role changes, removing people. */
  "member.manage": InHousehold;
  /** `role` is the role the invite would give. */
  "member.invite": InHousehold & { role: MemberRole };
  /** `userId`/`role` are the member being changed; `newRole` what they'd become. */
  "member.changeRole": InHousehold & { userId: string; role: MemberRole; newRole: MemberRole };
  "member.remove": InHousehold & { userId: string; role: MemberRole };
  /** `userId` is who the notification is for. */
  "notification.read": InHousehold & { userId: string };
};

export type Action = keyof PolicyResources;

type Rule<A extends Action> = (subject: Subject, resource: PolicyResources[A], env: Environment) => boolean;

// ── Building blocks ──────────────────────────────────────────────────────────

const isOwner = (subject: Subject) => subject.role === "owner";
/** Owners and editors change the household's money data; viewers only look. */
const isEditor = (subject: Subject) => subject.role === "owner" || subject.role === "editor";
/** Roles that can be handed out by invite or role change. Ownership never is. */
const isGrantableRole = (role: MemberRole) => role !== "owner";

// ── The rules ────────────────────────────────────────────────────────────────
// The mapped type makes TypeScript check that every action has a rule, with the right resource type.

const RULES: { [A in Action]: Rule<A> } = {
  "household.read": () => true,
  "household.update": isOwner,
  // Stricter than reading: a file is a copy that leaves the app (and can't be taken back when
  // someone leaves the household), so only the people who manage the money take one.
  "household.export": isEditor,

  "expense.create": isEditor,
  "expense.delete": isEditor,
  "category.manage": isEditor,
  "recurring.manage": isEditor,
  "asset.manage": isEditor,
  "goal.manage": isEditor,
  "bill.manage": isEditor,
  "task.manage": isEditor,
  // Reminders go to whoever a task is for, so it can only be for someone who can act on it.
  "task.assignTo": (subject, assignee) => isEditor(subject) && assignee.role !== "viewer",

  "member.manage": isOwner,
  "member.invite": (subject, invite) => isOwner(subject) && isGrantableRole(invite.role),
  // The owner's own row is never changed or removed here (there must always be exactly one owner).
  "member.changeRole": (subject, member) =>
    isOwner(subject) && member.role !== "owner" && member.userId !== subject.userId && isGrantableRole(member.newRole),
  "member.remove": (subject, member) => isOwner(subject) && member.role !== "owner" && member.userId !== subject.userId,

  // Everyone, viewers too, reads and dismisses their own notifications, and only their own.
  "notification.read": (subject, item) => item.userId === subject.userId,
};

// ── Deciding ─────────────────────────────────────────────────────────────────

/** Actions whose resource is just "this household" may leave it out; the others must pass it. */
type ResourceArg<A extends Action> = InHousehold extends PolicyResources[A]
  ? [resource?: PolicyResources[A]]
  : [resource: PolicyResources[A]];

/**
 * Whether `subject` may do `action` on `resource`. Nobody can touch another household's data:
 * that check runs first, for every action, so no rule can forget it.
 */
export function can<A extends Action>(subject: Subject | null | undefined, action: A, ...[resource]: ResourceArg<A>): boolean {
  if (!subject) return false;
  const rule = RULES[action] as Rule<A> | undefined;
  if (!rule) return false;
  const target = resource ?? ({ householdId: subject.householdId } as PolicyResources[A]);
  if (target.householdId !== subject.householdId) return false;
  return rule(subject, target, { now: new Date() });
}

/** Thrown when a policy check fails. Pages never offer such an action, so reaching this means a crafted request. */
export class ForbiddenError extends Error {
  constructor(action: Action) {
    super(`Not allowed: ${action}`);
    this.name = "ForbiddenError";
  }
}

/** can(), but throws ForbiddenError instead of returning false. */
export function authorize<A extends Action>(subject: Subject, action: A, ...resource: ResourceArg<A>): void {
  if (!can(subject, action, ...resource)) throw new ForbiddenError(action);
}
