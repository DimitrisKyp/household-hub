// Counts attempts for the limits in lib/throttle.ts, in the database (table rate_limit), so they hold
// across restarts and across the several copies of the app a serverless host runs.
// No policy check: these run before anyone is signed in, and a key says nothing about a household.
import "server-only";
import { createHmac } from "node:crypto";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimit } from "@/db/schema";
import type { Limit } from "@/lib/throttle";

/** Keys contain email and IP addresses: only a hash that can't be recomputed without the secret is stored. */
const stored = (key: string) =>
  createHmac("sha256", process.env.BETTER_AUTH_SECRET ?? "")
    .update(`rate-limit:${key}`)
    .digest("hex");

/**
 * Counts an attempt for `key`: 0 if it's within the limit, otherwise the minutes until it may try
 * again. Counting and checking are one statement, so attempts sent at the same moment can't all pass
 * before any of them is counted. That's why it runs BEFORE the password is checked; where only
 * failures should count, a success gives the attempt back (refundAttempt, clearAttempts).
 * If the database can't be reached this throws, and the form fails rather than going unlimited.
 */
export async function takeAttempt(key: string, { max, windowMs }: Limit) {
  const ended = sql`${rateLimit.resetAt} <= now()`;
  const [row] = await db
    .insert(rateLimit)
    .values({ key: stored(key), count: 1, resetAt: sql`now() + make_interval(secs => ${windowMs / 1000})` })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        // Stops at max + 1: more attempts while blocked change nothing, and don't extend the wait.
        count: sql`case when ${ended} then 1 else least(${rateLimit.count} + 1, ${max + 1}::int) end`,
        resetAt: sql`case when ${ended} then excluded.reset_at else ${rateLimit.resetAt} end`,
      },
    })
    .returning({
      count: rateLimit.count,
      minutes: sql`greatest(1, ceil(extract(epoch from ${rateLimit.resetAt} - now()) / 60))`.mapWith(Number),
    });
  return row.count > max ? row.minutes : 0;
}

/** Gives one attempt back (it turned out not to be a failure). */
export async function refundAttempt(key: string) {
  await db
    .update(rateLimit)
    .set({ count: sql`${rateLimit.count} - 1` })
    .where(and(eq(rateLimit.key, stored(key)), gt(rateLimit.count, 0)));
}

/** Forgets the attempts for `key` (e.g. after a successful sign-in). */
export async function clearAttempts(key: string) {
  await db.delete(rateLimit).where(eq(rateLimit.key, stored(key)));
}

/** True if `key` was used less than `ms` ago; otherwise records this attempt and returns false. */
export const isTooSoon = async (key: string, ms: number) => (await takeAttempt(key, { max: 1, windowMs: ms })) > 0;

/** Deletes the rows whose window has ended (the daily job). Returns how many. */
export async function deleteEndedLimits() {
  const { rowCount } = await db.delete(rateLimit).where(lt(rateLimit.resetAt, sql`now()`));
  return rowCount ?? 0;
}
