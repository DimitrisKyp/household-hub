// Households and membership: which household a user is in, creating one, and its settings.
import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { db } from "@/db";
import { category, household, householdMember } from "@/db/schema";
import { getTranslations } from "@/i18n/server";
import { liveMessage, publish } from "@/lib/live";
import { authorize } from "@/lib/policy";
import { CURRENCIES, timezones } from "@/lib/preferences";
import { oneOf, text } from "@/lib/validation";
import { ok, parseInput, type ServiceContext, type ServiceResult } from "@/lib/services/core";

export const MAX_HOUSEHOLD_NAME_LENGTH = 100;

/** The user's household and role (the one they own first, else the oldest), or null. Used by lib/dal.ts. */
export async function findMembership(userId: string) {
  const [row] = await db
    .select({
      householdId: household.id,
      householdName: household.name,
      currency: household.currency,
      timezone: household.timezone,
      role: householdMember.role,
    })
    .from(householdMember)
    .innerJoin(household, eq(household.id, householdMember.householdId))
    .where(eq(householdMember.userId, userId))
    .orderBy(sql`case when ${householdMember.role} = 'owner' then 0 else 1 end`, asc(householdMember.joinedAt))
    .limit(1);
  return row ?? null;
}

/** True if the user is (still) a member of the household. */
export async function isHouseholdMember(householdId: string, userId: string) {
  const [row] = await db
    .select({ id: householdMember.id })
    .from(householdMember)
    .where(and(eq(householdMember.householdId, householdId), eq(householdMember.userId, userId)));
  return Boolean(row);
}

// Starter categories for a new household: [key, monthly limit in the household currency or null,
// archived]. Only the first few are in use; the rest start archived, one click away on the
// Categories page. Named in the creator's language (budget messages, defaultCategories); after
// that they're the household's own data and are never translated again.
const DEFAULT_CATEGORIES: [key: string, monthlyLimit: number | null, isArchived: boolean][] = [
  ["groceries", 650, false],
  ["bills", 380, false],
  ["subscriptions", null, false],
  ["car", null, false],
  // Where imported bank transactions go when nothing better is known (services/statement-import.ts).
  ["other", null, false],
  ["transport", null, true],
  ["leisure", null, true],
  ["housing", null, true],
  ["utilities", null, true],
  ["insurance", null, true],
];

/**
 * Creates a household with `userId` as its owner, plus starter categories. All or nothing.
 * No policy check: anyone signed in may start a household of their own (sign-up, onboarding).
 */
export async function createHouseholdWithOwner({ userId, name }: { userId: string; name: string }) {
  const t = await getTranslations("budget");
  return db.transaction(async tx => {
    const [created] = await tx.insert(household).values({ name }).returning({ id: household.id });

    await tx.insert(householdMember).values({ householdId: created.id, userId, role: "owner" });

    await tx.insert(category).values(
      DEFAULT_CATEGORIES.map(([key, monthlyLimit, isArchived]) => ({
        householdId: created.id,
        name: t(`defaultCategories.${key}`),
        monthlyLimit,
        isArchived,
      })),
    );

    return created.id;
  });
}

// Messages are in the "account" namespace.
export const householdSettingsSchema = z.object({
  name: text({ max: MAX_HOUSEHOLD_NAME_LENGTH, required: "household.nameMissing", tooLong: "household.nameTooLong" }),
  currency: oneOf(CURRENCIES, "household.chooseCurrency"),
  timezone: z.string().refine(value => timezones().includes(value), { error: "household.chooseTimezone" }),
});

/** Renames the household, or changes its currency or timezone (owner only). */
export async function updateHouseholdSettings(ctx: ServiceContext, input: z.input<typeof householdSettingsSchema>): Promise<ServiceResult> {
  authorize(ctx.subject, "household.update");
  const parsed = parseInput(householdSettingsSchema, input);
  if (!parsed.ok) return parsed;

  await db.update(household).set(parsed.data).where(eq(household.id, ctx.householdId));
  // Currency and timezone change every page, the top bar included.
  revalidatePath("/", "layout");
  await publish({
    householdId: ctx.householdId,
    kind: "members",
    actorId: ctx.user.id,
    message: liveMessage("householdSettingsUpdated", { name: ctx.user.name }),
  });
  return ok();
}
