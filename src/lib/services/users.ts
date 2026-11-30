// A user's own account data: saved theme and language. Every function takes the signed-in user's
// own id (from the session), never one from a form, so a user can only ever read or change their own.
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { user, userPreference, type Theme } from "@/db/schema";
import type { Locale } from "@/i18n/config";

/** True if a user row exists (sign-up: Better Auth returns a fake user for an email that's already registered). */
export async function userExists(userId: string) {
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.id, userId));
  return Boolean(row);
}

export async function savedTheme(userId: string) {
  const [row] = await db.select({ theme: userPreference.theme }).from(userPreference).where(eq(userPreference.userId, userId));
  return row?.theme ?? null;
}

export async function saveTheme(userId: string, theme: Theme) {
  await db.insert(userPreference).values({ userId, theme }).onConflictDoUpdate({ target: userPreference.userId, set: { theme } });
}

/** The language the user chose ("en", "el"), or null if they never did. */
export async function savedLocale(userId: string) {
  const [row] = await db.select({ locale: userPreference.locale }).from(userPreference).where(eq(userPreference.userId, userId));
  return row?.locale ?? null;
}

export async function saveLocale(userId: string, locale: Locale | null) {
  await db.insert(userPreference).values({ userId, locale }).onConflictDoUpdate({ target: userPreference.userId, set: { locale } });
}
