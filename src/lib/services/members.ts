// Household members and the invites to join: listing them, inviting, changing roles, removing.
// Managing is owner-only; the rules (who can be changed, which roles can be given) are in lib/policy.ts.
// Messages are in the "members" namespace.
import "server-only";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { db } from "@/db";
import { householdMember, invite, user, type MemberRole } from "@/db/schema";
import { sendInviteEmail, siteUrl } from "@/lib/email";
import { EMAIL_COOLDOWN_MS, EMAIL_PATTERN, isUniqueViolation, UUID_PATTERN } from "@/lib/forms";
import { announce } from "@/lib/live";
import { roleChangedMessage } from "@/lib/notification-messages";
import { authorize, can } from "@/lib/policy";
import { isTooSoon } from "@/lib/services/rate-limits";
import { oneOf } from "@/lib/validation";
import { badRequest, conflict, invalid, notFound, ok, parseInput, type ServiceContext, type ServiceResult } from "@/lib/services/core";
import {
  hashInviteToken,
  INVITABLE_ROLES,
  INVITE_TTL_DAYS,
  inviteExpiry,
  newInviteToken,
  type InvitableRole,
} from "@/lib/services/invites";
import { notify } from "@/lib/services/notifications";

// ── Reads ────────────────────────────────────────────────────────────────────

/** The member's role in this household, or null if they aren't one (ids from forms are checked with this). */
export async function findMemberRole(householdId: string, userId: string): Promise<MemberRole | null> {
  if (!userId || userId.length > 64) return null;
  const [row] = await db
    .select({ role: householdMember.role })
    .from(householdMember)
    .where(and(eq(householdMember.householdId, householdId), eq(householdMember.userId, userId)));
  return row?.role ?? null;
}

/** Members of the household, owner first, then by join date. */
export async function listMembers(ctx: ServiceContext) {
  authorize(ctx.subject, "household.read");
  return db
    .select({
      memberId: householdMember.id,
      userId: user.id,
      name: user.name,
      email: user.email,
      role: householdMember.role,
      joinedAt: householdMember.joinedAt,
    })
    .from(householdMember)
    .innerJoin(user, eq(user.id, householdMember.userId))
    .where(eq(householdMember.householdId, ctx.householdId))
    .orderBy(sql`case when ${householdMember.role} = 'owner' then 0 else 1 end`, asc(householdMember.joinedAt));
}

/** Members who can be given a task or pay a bill (for the pickers): the same rule as "task.assignTo". */
export async function listAssignableMembers(ctx: ServiceContext) {
  authorize(ctx.subject, "household.read");
  return db
    .select({ userId: householdMember.userId, name: user.name })
    .from(householdMember)
    .innerJoin(user, eq(user.id, householdMember.userId))
    .where(and(eq(householdMember.householdId, ctx.householdId), inArray(householdMember.role, ["owner", "editor"])))
    .orderBy(asc(user.name));
}

/** Invites not yet accepted or revoked (including expired ones, so they can be resent). Owner only. */
export async function listOpenInvites(ctx: ServiceContext) {
  authorize(ctx.subject, "member.manage");
  return db
    .select({ id: invite.id, email: invite.email, role: invite.role, expiresAt: invite.expiresAt })
    .from(invite)
    .where(and(eq(invite.householdId, ctx.householdId), isNull(invite.acceptedAt), isNull(invite.revokedAt)))
    .orderBy(asc(invite.createdAt));
}

// ── Invites ──────────────────────────────────────────────────────────────────

export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().max(255, { error: "errors.invalidEmail" }).regex(EMAIL_PATTERN, { error: "errors.invalidEmail" }),
  role: oneOf(INVITABLE_ROLES, "errors.chooseRole"),
});

// Creates the invite (or refreshes the open one for that email with a new link and expiry) and emails it.
async function issueInvite(ctx: ServiceContext, email: string, role: InvitableRole): Promise<ServiceResult<{ email: string }>> {
  authorize(ctx.subject, "member.invite", { householdId: ctx.householdId, role });
  if (await isTooSoon(`invite:${ctx.householdId}:${email}`, EMAIL_COOLDOWN_MS)) return conflict("errors.inviteTooSoon");

  const token = newInviteToken();
  const values = { tokenHash: hashInviteToken(token), role, expiresAt: inviteExpiry(), invitedByUserId: ctx.user.id };
  try {
    await db.transaction(async tx => {
      // Lock the open invite (if any) so two clicks at once can't both create one.
      const [open] = await tx
        .select({ id: invite.id })
        .from(invite)
        .where(
          and(
            eq(invite.householdId, ctx.householdId),
            sql`lower(${invite.email}) = ${email}`,
            isNull(invite.acceptedAt),
            isNull(invite.revokedAt),
          ),
        )
        .for("update");
      // Refreshing replaces the token, so any older link for this address stops working.
      if (open) await tx.update(invite).set(values).where(eq(invite.id, open.id));
      else await tx.insert(invite).values({ ...values, householdId: ctx.householdId, email });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return conflict("errors.inviteRace");
    throw error;
  }
  revalidatePath("/members");

  try {
    await sendInviteEmail({
      to: email,
      inviterName: ctx.user.name,
      householdName: ctx.householdName,
      role,
      url: siteUrl(`/invite/${token}`),
      expiresInDays: INVITE_TTL_DAYS,
    });
  } catch (error) {
    console.error("Sending invite email failed", error);
    return conflict("errors.emailFailed", { email });
  }
  return ok({ email });
}

export async function inviteMember(ctx: ServiceContext, input: z.input<typeof inviteSchema>): Promise<ServiceResult<{ email: string }>> {
  authorize(ctx.subject, "member.manage");
  const parsed = parseInput(inviteSchema, input);
  if (!parsed.ok) return parsed;
  const { email, role } = parsed.data;

  const [alreadyMember] = await db
    .select({ id: householdMember.id })
    .from(householdMember)
    .innerJoin(user, eq(user.id, householdMember.userId))
    .where(and(eq(householdMember.householdId, ctx.householdId), sql`lower(${user.email}) = ${email}`));
  if (alreadyMember) return invalid({ email: { key: "errors.alreadyMember" } });

  return issueInvite(ctx, email, role);
}

// An open invite of this household, by id (from a hidden form field).
async function findOpenInvite(householdId: string, inviteId: string) {
  if (!UUID_PATTERN.test(inviteId)) return null;
  const [row] = await db
    .select({ id: invite.id, email: invite.email, role: invite.role })
    .from(invite)
    .where(and(eq(invite.id, inviteId), eq(invite.householdId, householdId), isNull(invite.acceptedAt), isNull(invite.revokedAt)));
  return row ?? null;
}

export async function resendInvite(ctx: ServiceContext, inviteId: string): Promise<ServiceResult<{ email: string }>> {
  authorize(ctx.subject, "member.manage");
  const open = await findOpenInvite(ctx.householdId, inviteId);
  // The database never stores an "owner" invite, but the type allows it: the policy re-checks the role.
  if (!open || open.role === "owner") return notFound("errors.inviteGone");
  return issueInvite(ctx, open.email.toLowerCase(), open.role);
}

export async function revokeInvite(ctx: ServiceContext, inviteId: string): Promise<ServiceResult> {
  authorize(ctx.subject, "member.manage");
  const open = await findOpenInvite(ctx.householdId, inviteId);
  if (!open) return notFound("errors.inviteGone");
  await db.update(invite).set({ revokedAt: new Date() }).where(eq(invite.id, open.id));
  revalidatePath("/members");
  return ok();
}

// ── Members ──────────────────────────────────────────────────────────────────

// A member row of this household (identified by household_member.id, as the page sends it).
async function findMember(householdId: string, memberId: string) {
  if (!UUID_PATTERN.test(memberId)) return null;
  const [row] = await db
    .select({
      id: householdMember.id,
      householdId: householdMember.householdId,
      userId: householdMember.userId,
      role: householdMember.role,
    })
    .from(householdMember)
    .where(and(eq(householdMember.id, memberId), eq(householdMember.householdId, householdId)));
  return row ?? null;
}

// Also in the UPDATE/DELETE itself: the owner's row can't change between the check and the write.
const nonOwnerRow = (memberId: string) => and(eq(householdMember.id, memberId), ne(householdMember.role, "owner"));

export async function changeMemberRole(
  ctx: ServiceContext,
  { memberId, role }: { memberId: string; role: string },
): Promise<ServiceResult<{ role: InvitableRole }>> {
  authorize(ctx.subject, "member.manage");
  const parsed = parseInput(z.object({ role: oneOf(INVITABLE_ROLES, "errors.chooseRole") }), { role });
  if (!parsed.ok) return badRequest("errors.chooseRole");
  const newRole = parsed.data.role;

  const member = await findMember(ctx.householdId, memberId);
  // The owner (or yourself) isn't an error a person can fix by retrying: same message as a missing row.
  if (!member || !can(ctx.subject, "member.changeRole", { ...member, newRole })) return conflict("errors.cantChange");

  const updated = await db
    .update(householdMember)
    .set({ role: newRole })
    .where(nonOwnerRow(member.id))
    .returning({ id: householdMember.id });
  if (!updated.length) return conflict("errors.cantChange");
  await announce(ctx, "members");
  await notify(db, {
    householdId: ctx.householdId,
    userIds: [member.userId],
    type: "member",
    ...roleChangedMessage({ role: newRole, householdName: ctx.householdName }),
    link: "/members",
  });
  revalidatePath("/members");
  return ok({ role: newRole });
}

/** Takes someone out of the household. Their account stays; they just lose access (checked on every request). */
export async function removeMember(ctx: ServiceContext, memberId: string): Promise<ServiceResult<{ name: string | null }>> {
  authorize(ctx.subject, "member.manage");
  const member = await findMember(ctx.householdId, memberId);
  if (!member || !can(ctx.subject, "member.remove", member)) return conflict("errors.cantRemove");

  const removed = await db.delete(householdMember).where(nonOwnerRow(member.id)).returning({ id: householdMember.id });
  if (!removed.length) return conflict("errors.cantRemove");
  const [gone] = await db.select({ name: user.name }).from(user).where(eq(user.id, member.userId));
  await announce(ctx, "members");
  revalidatePath("/members");
  return ok({ name: gone?.name ?? null });
}
