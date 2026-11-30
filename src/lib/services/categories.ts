// Spending categories with their monthly limits, shared by expenses, bills and budgets.
// Messages are in the "budget" namespace.
import "server-only";
import { and, asc, count, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { db } from "@/db";
import { category, expense } from "@/db/schema";
import { isForeignKeyViolation, isUniqueViolation, UUID_PATTERN } from "@/lib/forms";
import { announce, liveMessage } from "@/lib/live";
import { authorize } from "@/lib/policy";
import { optionalMoney, text } from "@/lib/validation";
import { conflict, invalid, notFound, ok, parseInput, type ServiceContext, type ServiceResult } from "@/lib/services/core";

export const MAX_CATEGORY_NAME_LENGTH = 50;

/** The budget feeds the dashboard totals, so these pages are refreshed, here and for everyone else. */
export async function refreshBudgetPages(ctx: ServiceContext) {
  revalidatePath("/budget");
  revalidatePath("/categories");
  revalidatePath("/");
  await announce(ctx, "budget", liveMessage("budgetUpdated", { name: ctx.user.name }));
}

/** The category if it belongs to this household (and isn't archived, unless allowed), else null. */
export async function findCategory(householdId: string, categoryId: string, { allowArchived = false }: { allowArchived?: boolean } = {}) {
  if (!UUID_PATTERN.test(categoryId)) return null;
  const [row] = await db
    .select({ id: category.id, name: category.name, isArchived: category.isArchived })
    .from(category)
    .where(and(eq(category.id, categoryId), eq(category.householdId, householdId)));
  if (!row || (row.isArchived && !allowArchived)) return null;
  return row;
}

/** Categories in alphabetical order. Archived ones are only included when asked for. */
export async function listCategories(ctx: ServiceContext, { includeArchived = false }: { includeArchived?: boolean } = {}) {
  authorize(ctx.subject, "household.read");
  return db
    .select({ id: category.id, name: category.name, monthlyLimit: category.monthlyLimit, isArchived: category.isArchived })
    .from(category)
    .where(
      includeArchived
        ? eq(category.householdId, ctx.householdId)
        : and(eq(category.householdId, ctx.householdId), eq(category.isArchived, false)),
    )
    .orderBy(asc(category.name));
}

// "" = no limit; otherwise a non-negative amount.
const monthlyLimit = optionalMoney("errors.limit", { allowZero: true });

export const categorySchema = z.object({
  name: text({ max: MAX_CATEGORY_NAME_LENGTH, required: "errors.nameCategory", tooLong: "errors.categoryNameLength" }),
  monthlyLimit,
});

export async function createCategory(ctx: ServiceContext, input: z.input<typeof categorySchema>): Promise<ServiceResult> {
  authorize(ctx.subject, "category.manage");
  const parsed = parseInput(categorySchema, input);
  if (!parsed.ok) return parsed;

  try {
    await db.insert(category).values({ householdId: ctx.householdId, name: parsed.data.name, monthlyLimit: parsed.data.monthlyLimit });
  } catch (error) {
    // The database's unique index on (household, lower(name)) is the real guard, also against two people at once.
    if (isUniqueViolation(error)) return invalid({ name: { key: "errors.categoryExists" } });
    throw error;
  }
  await refreshBudgetPages(ctx);
  return ok();
}

export async function updateCategoryLimit(
  ctx: ServiceContext,
  input: { categoryId: string; monthlyLimit: string },
): Promise<ServiceResult> {
  authorize(ctx.subject, "category.manage");
  const found = await findCategory(ctx.householdId, input.categoryId);
  if (!found) return notFound("errors.categoryGone");
  const parsed = parseInput(z.object({ monthlyLimit }), input);
  if (!parsed.ok) return parsed;

  await db.update(category).set({ monthlyLimit: parsed.data.monthlyLimit }).where(eq(category.id, found.id));
  await refreshBudgetPages(ctx);
  return ok();
}

/** Archived categories disappear from pickers and the budget breakdown, but past expenses keep them. */
export async function setCategoryArchived(
  ctx: ServiceContext,
  { categoryId, archived }: { categoryId: string; archived: boolean },
): Promise<ServiceResult<{ name: string }>> {
  authorize(ctx.subject, "category.manage");
  const found = await findCategory(ctx.householdId, categoryId, { allowArchived: true });
  if (!found) return notFound("errors.categoryGone");

  await db.update(category).set({ isArchived: archived }).where(eq(category.id, found.id));
  await refreshBudgetPages(ctx);
  return ok({ name: found.name });
}

/**
 * Deleting is for categories nobody has used: one with expenses can only be archived, so past
 * expenses keep their category (the database refuses too). Bills in it are left without one.
 */
export async function deleteCategory(ctx: ServiceContext, categoryId: string): Promise<ServiceResult<{ name: string }>> {
  authorize(ctx.subject, "category.manage");
  const found = await findCategory(ctx.householdId, categoryId, { allowArchived: true });
  if (!found) return notFound("errors.categoryGone");
  const inUse = conflict("errors.categoryInUse", { name: found.name });

  const [{ used }] = await db.select({ used: count() }).from(expense).where(eq(expense.categoryId, found.id));
  if (used > 0) return inUse;
  try {
    await db.delete(category).where(eq(category.id, found.id));
  } catch (error) {
    // An expense was logged under it a moment ago.
    if (isForeignKeyViolation(error)) return inUse;
    throw error;
  }
  await refreshBudgetPages(ctx);
  return ok({ name: found.name });
}
