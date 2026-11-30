// What the household owns (bank accounts, crypto, property) at its current value. Messages are in "budget".
import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { db } from "@/db";
import { asset } from "@/db/schema";
import { ASSET_KINDS } from "@/lib/calculations";
import { UUID_PATTERN } from "@/lib/forms";
import { announce, liveMessage } from "@/lib/live";
import { authorize } from "@/lib/policy";
import { money, oneOf, text } from "@/lib/validation";
import { notFound, ok, parseInput, type ServiceContext, type ServiceResult } from "@/lib/services/core";

export const MAX_ASSET_NAME_LENGTH = 120;

/** What the household owns, largest first. */
export async function listAssets(ctx: ServiceContext) {
  authorize(ctx.subject, "household.read");
  return db
    .select({ id: asset.id, name: asset.name, kind: asset.kind, value: asset.value })
    .from(asset)
    .where(eq(asset.householdId, ctx.householdId))
    .orderBy(desc(asset.value), asc(asset.name));
}

// Only the Finances page shows assets.
async function refreshAssets(ctx: ServiceContext) {
  revalidatePath("/budget");
  await announce(ctx, "budget", liveMessage("budgetUpdated", { name: ctx.user.name }));
}

async function findAsset(householdId: string, assetId: string) {
  if (!UUID_PATTERN.test(assetId)) return null;
  const [row] = await db
    .select({ id: asset.id, name: asset.name })
    .from(asset)
    .where(and(eq(asset.id, assetId), eq(asset.householdId, householdId)));
  return row ?? null;
}

const assetValue = money("errors.assetValue", { allowZero: true });

export const assetSchema = z.object({
  name: text({ max: MAX_ASSET_NAME_LENGTH, required: "errors.assetName", tooLong: "errors.nameTooLong" }),
  kind: oneOf(ASSET_KINDS, "errors.assetKind"),
  value: assetValue,
});

export async function createAsset(ctx: ServiceContext, input: z.input<typeof assetSchema>): Promise<ServiceResult> {
  authorize(ctx.subject, "asset.manage");
  const parsed = parseInput(assetSchema, input);
  if (!parsed.ok) return parsed;
  await db.insert(asset).values({ householdId: ctx.householdId, ...parsed.data });
  await refreshAssets(ctx);
  return ok();
}

export async function updateAssetValue(ctx: ServiceContext, input: { assetId: string; value: string }): Promise<ServiceResult> {
  authorize(ctx.subject, "asset.manage");
  const found = await findAsset(ctx.householdId, input.assetId);
  if (!found) return notFound("errors.assetGone");
  const parsed = parseInput(z.object({ value: assetValue }), input);
  if (!parsed.ok) return parsed;
  await db.update(asset).set({ value: parsed.data.value }).where(eq(asset.id, found.id));
  await refreshAssets(ctx);
  return ok();
}

export async function deleteAsset(ctx: ServiceContext, assetId: string): Promise<ServiceResult<{ name: string }>> {
  authorize(ctx.subject, "asset.manage");
  const found = await findAsset(ctx.householdId, assetId);
  if (!found) return notFound("errors.assetGone");
  await db.delete(asset).where(eq(asset.id, found.id));
  await refreshAssets(ctx);
  return ok({ name: found.name });
}
