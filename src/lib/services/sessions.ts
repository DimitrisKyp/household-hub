// The signed-in user's own sessions (one per device or browser they're signed in on), for the
// "Signed-in devices" list on the Account page, and signing them out.
//
// A session token IS the login: whoever has it is signed in as that user. So the token never
// leaves this file: the page gets each session's id, which on its own lets nobody in. And every
// query is scoped to the user in SQL (WHERE user_id = ...), so an id from someone else's session
// simply isn't found.
//
// Signed-out devices stop working within 5 minutes, not at once: they keep a signed copy of their
// session in a cookie for that long (session.cookieCache in lib/auth.ts), without asking the database.
import "server-only";
import { and, desc, eq, gt, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { session } from "@/db/schema";
import { badRequest, notFound, ok, type ServiceContext, type ServiceResult } from "@/lib/services/core";

/** The user's sessions that haven't expired, most recently active first; `current` marks this browser. */
export async function listMySessions(ctx: ServiceContext, currentSessionId: string) {
  const rows = await db
    .select({
      id: session.id,
      createdAt: session.createdAt,
      // Better Auth renews a session at most once a day (session.updateAge), so this is "active
      // around this day", not to the minute.
      lastActiveAt: session.updatedAt,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
    })
    .from(session)
    .where(and(eq(session.userId, ctx.user.id), gt(session.expiresAt, sql`now()`)))
    .orderBy(desc(session.updatedAt));
  return rows.map(row => ({ ...row, current: row.id === currentSessionId })).sort((a, b) => Number(b.current) - Number(a.current));
}

/** Signs out one of the user's other devices. This browser signs out with the normal Sign out. */
export async function revokeMySession(ctx: ServiceContext, currentSessionId: string, sessionId: string): Promise<ServiceResult> {
  // Better Auth's ids are random letters and digits: anything else isn't one of them.
  if (!/^[\w-]{8,64}$/.test(sessionId)) return badRequest("sessions.notFound");
  if (sessionId === currentSessionId) return badRequest("sessions.useSignOut");
  const removed = await db
    .delete(session)
    .where(and(eq(session.id, sessionId), eq(session.userId, ctx.user.id)))
    .returning({ id: session.id });
  if (!removed.length) return notFound("sessions.notFound");
  revalidatePath("/account");
  return ok();
}

/** Signs out every device but this one. Returns how many were signed out. */
export async function revokeMyOtherSessions(ctx: ServiceContext, currentSessionId: string): Promise<ServiceResult<{ count: number }>> {
  const removed = await db
    .delete(session)
    .where(and(eq(session.userId, ctx.user.id), ne(session.id, currentSessionId)))
    .returning({ id: session.id });
  revalidatePath("/account");
  return ok({ count: removed.length });
}
