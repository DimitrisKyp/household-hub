// Attribute-based access control (ABAC): the single source of truth for who may do what.
//
// A decision looks at three sets of attributes:
// - subject: who is acting (their user id, household and role there),
// - resource: what they act on (its household, and whatever else a rule needs: who created it,
//   whose notification it is, the role of the member being changed...),
// - environment: the circumstances (the current time, and today's date where the household lives).
//
// Services call authorize() before reading or changing anything, so this is what actually protects
// the data. Pages call can() with the same rules to decide which buttons to show; hiding a button
// is only a convenience, never the protection.
//
// Pure: no database access, no framework imports. Services load the resource's attributes and pass
// them in, which keeps every rule easy to test and to read in one place.
import type { MemberRole } from "@/db/schema";
import { todayIn } from "@/lib/format";

/**
 * Who is acting: comes from the signed-in user's membership (lib/dal.ts). `timezone` is their
 * household's, so rules about dates ("is November still open?") use the household's calendar.
 */
export type Subject = { userId: string; householdId: string; role: MemberRole; timezone: string };

/** The circumstances of a request: the moment, and that moment's date in the household ("YYYY-MM-DD"). */
export type Environment = { now: Date; today: string };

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
  /** Having the language model write a month's summary (it costs money per request; reading one doesn't). */
  "insights.summarize": InHousehold;
  /** Asking the AI assistant about the household's money and the app: it only reads what the member can see anyway. */
  "assistant.ask": InHousehold;
  /** Adding expenses at all (the form). Each one's date is checked with "expense.createOn". */
  "expense.create": InHousehold;
  /** Adding an expense dated `spentOn`. */
  "expense.createOn": InHousehold & { spentOn: string };
  /** Deleting one expense: who added it, when, and the day it's dated. */
  "expense.delete": InHousehold & { createdByUserId: string | null; createdAt: Date; spentOn: string };
  /** Changing one saved expense: the same attributes. The new date is checked with "expense.createOn". */
  "expense.update": InHousehold & { createdByUserId: string | null; createdAt: Date; spentOn: string };
  "category.manage": InHousehold;
  "recurring.manage": InHousehold;
  /** Connecting a bank, reconnecting it when its consent runs out, removing it. */
  "bank.manage": InHousehold;
  /** Asking the connected banks for the latest balances and transactions ("Sync now"). */
  "bank.sync": InHousehold;
  "goal.manage": InHousehold;
  /** Taking money out of a goal: `ownerUserId` is whose goal it is (null = nobody's). */
  "goal.withdraw": InHousehold & { ownerUserId: string | null };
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

const monthIndex = (isoDate: string) => {
  const [year, month] = isoDate.split("-").map(Number);
  return year * 12 + month - 1;
};

/**
 * Past months close for changes: a month stays open until the end of the month after it, so in
 * December both November and December are open, and October is closed. Keeps past reports stable.
 */
export const isMonthOpen = (isoDate: string, today: string) => monthIndex(today) - monthIndex(isoDate) <= 1;

/** The first day an editor can still add or delete expenses on (the 1st of last month), for date pickers. */
export function firstOpenDay(today: string) {
  const index = monthIndex(today) - 1;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`;
}

/** How long anyone who can edit may delete an expense someone else added: time to fix a mistake. */
export const UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Deleting and changing a saved expense follow the same rule. */
function mayChangeExpense(
  subject: Subject,
  item: InHousehold & { createdByUserId: string | null; createdAt: Date; spentOn: string },
  env: Environment,
) {
  return (
    isOwner(subject) ||
    (isEditor(subject) &&
      isMonthOpen(item.spentOn, env.today) &&
      (item.createdByUserId === subject.userId || env.now.getTime() - item.createdAt.getTime() < UNDO_WINDOW_MS))
  );
}

// ── The rules ────────────────────────────────────────────────────────────────
// The mapped type makes TypeScript check that every action has a rule, with the right resource type.

const RULES: { [A in Action]: Rule<A> } = {
  "household.read": () => true,
  "household.update": isOwner,
  // Stricter than reading: a file is a copy that leaves the app (and can't be taken back when
  // someone leaves the household), so only the people who manage the money take one.
  "household.export": isEditor,
  // Each summary is a paid request to the model, so only the people who manage the money ask for
  // one. Everyone reads the summaries that exist ("household.read").
  "insights.summarize": isEditor,
  // Everyone: it reads only what they can see on the pages. The daily limit keeps the cost down.
  "assistant.ask": () => true,

  "expense.create": isEditor,
  // The owner can still correct a closed month; editors only change open ones.
  "expense.createOn": (subject, item, env) => isOwner(subject) || (isEditor(subject) && isMonthOpen(item.spentOn, env.today)),
  // Editors delete or change in open months only, and only what they added themselves, or anyone's
  // entry in its first 24 hours (to fix a mistake). The owner may delete or change anything.
  "expense.delete": mayChangeExpense,
  "expense.update": mayChangeExpense,
  "category.manage": isEditor,
  "recurring.manage": isEditor,
  // A bank connection reads someone's own accounts with their bank login, so the owner decides
  // which ones. Everyone sees the balances ("household.read"); the transactions become expenses
  // through "expense.create", like a statement import.
  "bank.manage": isOwner,
  "bank.sync": isEditor,
  "goal.manage": isEditor,
  // Anyone who edits may add to a goal; taking money out is for the goal's owner (or the household's).
  "goal.withdraw": (subject, item) => isOwner(subject) || (isEditor(subject) && item.ownerUserId === subject.userId),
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
  const now = new Date();
  return rule(subject, target, { now, today: todayIn(subject.timezone) });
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

/**
 * The earliest date this person may give an expense, for date pickers: null for no limit. Asks the
 * policy rather than checking the role: if the day before the open months is allowed (it is for the
 * owner), there's no limit.
 */
export function firstExpenseDay(subject: Subject, today: string) {
  const openFrom = firstOpenDay(today);
  const dayBeforeOpen = new Date(Date.parse(`${openFrom}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return can(subject, "expense.createOn", { householdId: subject.householdId, spentOn: dayBeforeOpen }) ? null : openFrom;
}
