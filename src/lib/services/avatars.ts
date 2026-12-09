// Profile photos people upload on the Account page. Per user, not per household: the checks are
// "is it you" (changing it) and "do you share a household" (seeing it), so there's no policy action.
import "server-only";
import { and, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { householdMember, userAvatar, type AvatarType } from "@/db/schema";
import { conflict, ok, type ServiceResult } from "@/lib/services/core";

/** The browser sends 256×256 (a few tens of KB); this leaves room without letting big files in. */
export const MAX_AVATAR_BYTES = 200_000;

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) => signature.every((byte, i) => bytes[offset + i] === byte);

/**
 * The image type from the file's first bytes, never from its name or the browser's word for it.
 * Only JPEG, PNG and WebP: not SVG, which can carry scripts.
 */
export function imageTypeOf(bytes: Uint8Array): AvatarType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  // "RIFF" …size… "WEBP"
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

/** Saves `file` as `userId`'s photo, replacing any earlier one. Messages are in the "account" namespace. */
export async function saveAvatar(userId: string, file: File): Promise<ServiceResult> {
  if (file.size === 0) return conflict("photo.errors.empty");
  if (file.size > MAX_AVATAR_BYTES) return conflict("photo.errors.tooBig");
  const data = Buffer.from(await file.arrayBuffer());
  const contentType = imageTypeOf(data);
  if (!contentType) return conflict("photo.errors.type");
  await db
    .insert(userAvatar)
    .values({ userId, contentType, data })
    .onConflictDoUpdate({ target: userAvatar.userId, set: { contentType, data, updatedAt: new Date() } });
  return ok();
}

export async function removeAvatar(userId: string) {
  await db.delete(userAvatar).where(eq(userAvatar.userId, userId));
}

/**
 * The address of `userId`'s uploaded photo, or null without one. It carries the photo's version
 * (?v=…), so it can be cached for good and a new photo gets a new address.
 */
export async function avatarUrl(userId: string): Promise<string | null> {
  const [row] = await db.select({ updatedAt: userAvatar.updatedAt }).from(userAvatar).where(eq(userAvatar.userId, userId));
  return row ? `/api/avatar/${encodeURIComponent(userId)}?v=${row.updatedAt.getTime()}` : null;
}

/** `ownerId`'s photo, if `viewerId` may see it: their own, or someone in a household they share. */
export async function avatarFor(viewerId: string, ownerId: string) {
  if (viewerId !== ownerId) {
    const viewer = alias(householdMember, "viewer");
    const [shared] = await db
      .select({ householdId: householdMember.householdId })
      .from(householdMember)
      .innerJoin(viewer, and(eq(viewer.householdId, householdMember.householdId), eq(viewer.userId, viewerId)))
      .where(eq(householdMember.userId, ownerId))
      .limit(1);
    if (!shared) return null;
  }
  const [row] = await db
    .select({ contentType: userAvatar.contentType, data: userAvatar.data })
    .from(userAvatar)
    .where(eq(userAvatar.userId, ownerId));
  return row ?? null;
}
