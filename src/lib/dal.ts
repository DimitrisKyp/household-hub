// Data Access Layer: the single place that answers "who is this user, and which household are they in?".
// Every page, Server Action and Route Handler that touches household data starts here, then passes
// the context to a service (lib/services), which checks the policy (lib/policy.ts) and runs the queries.
import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/lib/auth";
import type { Subject } from "@/lib/policy";
import { findMembership } from "@/lib/services/households";

/** The current session ({ session, user }) or null. Validated against the database. */
export const getSession = cache(async () => auth.api.getSession({ headers: await headers() }));

/** The logged-in user, or redirect to sign-in. */
export const requireUser = cache(async () => {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  return session.user;
});

/**
 * The household the user works in, with their role, or null if they belong to none.
 * A user can belong to several households; until there is a switcher, the one they own
 * (otherwise the oldest membership) is used.
 */
export const getMembership = cache((userId: string) => findMembership(userId));

/**
 * User + household + role (+ the same as a policy subject), or null if they belong to no household.
 * Route Handlers call this with the user from their own getSession(): React cache() only removes
 * repeated calls while rendering Server Components, so in a Route Handler every getSession() is
 * another two queries (session, then user). Seen in the query log (DB_LOG_QUERIES=1).
 */
export async function householdContextFor<User extends { id: string }>(user: User) {
  const membership = await getMembership(user.id);
  if (!membership) return null;
  const subject: Subject = {
    userId: user.id,
    householdId: membership.householdId,
    role: membership.role,
    timezone: membership.timezone,
  };
  return { user, ...membership, subject };
}

/** User + household + role (+ policy subject), or redirect (to sign-in, or to onboarding if they have no household). */
export const requireHousehold = cache(async () => {
  const user = await requireUser();
  const context = await householdContextFor(user);
  if (!context) redirect("/onboarding");
  return context;
});

/** What requireHousehold returns, and what every household service takes as its first argument. */
export type HouseholdContext = Awaited<ReturnType<typeof requireHousehold>>;
