"use server";

// Server Actions for the budget: recurring income and bills, categories with monthly limits, and
// assets. FormData in, FormState out; the work is in lib/services (recurring, categories, assets).
import { getTranslations } from "@/i18n/server";
import { failureState } from "@/lib/action-state";
import { requireHousehold } from "@/lib/dal";
import { field, fields, type FormState } from "@/lib/forms";
import { createAsset, deleteAsset, updateAssetValue, type assetSchema } from "@/lib/services/assets";
import { createCategory, deleteCategory, setCategoryArchived, updateCategoryLimit, type categorySchema } from "@/lib/services/categories";
import { createRecurringItem, deleteRecurringItem, updateBillCategory, type RecurringItemInput } from "@/lib/services/recurring";
import type * as z from "zod";

const RECURRING_FIELDS = ["title", "amount", "frequency", "categoryId", "memberUserId"] as const;
const CATEGORY_FIELDS = ["name", "monthlyLimit"] as const;
const ASSET_FIELDS = ["name", "kind", "value"] as const;

/** Form field names, derived from each service's input type. */
type FormValues<Input> = Partial<Record<Exclude<keyof Input, "type">, string>>;
export type RecurringItemFormState = FormState<FormValues<RecurringItemInput>>;
export type CategoryFormState = FormState<FormValues<z.input<typeof categorySchema>>>;
export type AssetFormState = FormState<FormValues<z.input<typeof assetSchema>>>;

const budgetMessages = () => getTranslations("budget");

// ── Recurring income and bills ───────────────────────────────────────────────

export async function addRecurringItemAction(_previousState: RecurringItemFormState, formData: FormData): Promise<RecurringItemFormState> {
  const ctx = await requireHousehold();
  const values = fields(formData, RECURRING_FIELDS);
  const [result, t] = await Promise.all([createRecurringItem(ctx, { type: field(formData, "type"), ...values }), budgetMessages()]);
  if (!result.ok) return failureState(t, result, { values });
  // Keep the choices (frequency, category, member) for the next entry; clear the rest.
  return {
    success: t("success.added", { name: values.title }),
    values: { frequency: values.frequency, categoryId: values.categoryId, memberUserId: values.memberUserId },
  };
}

export async function updateBillCategoryAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const input = { itemId: field(formData, "itemId"), categoryId: field(formData, "categoryId") };
  const [result, t] = await Promise.all([updateBillCategory(ctx, input), budgetMessages()]);
  return result.ok ? { success: t("success.movedTo", { category: result.data.categoryName }) } : failureState(t, result);
}

export async function deleteRecurringItemAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([deleteRecurringItem(ctx, field(formData, "itemId")), budgetMessages()]);
  return result.ok ? { success: t("success.removed") } : failureState(t, result);
}

// ── Categories ───────────────────────────────────────────────────────────────

export async function addCategoryAction(_previousState: CategoryFormState, formData: FormData): Promise<CategoryFormState> {
  const ctx = await requireHousehold();
  const values = fields(formData, CATEGORY_FIELDS);
  const [result, t] = await Promise.all([createCategory(ctx, values), budgetMessages()]);
  if (!result.ok) return failureState(t, result, { values });
  return { success: t("success.added", { name: values.name }), values: {} };
}

export async function updateCategoryLimitAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const input = { categoryId: field(formData, "categoryId"), monthlyLimit: field(formData, "monthlyLimit") };
  const [result, t] = await Promise.all([updateCategoryLimit(ctx, input), budgetMessages()]);
  return result.ok ? { success: t("success.saved") } : failureState(t, result, { single: true });
}

/** Archived categories disappear from pickers and the budget breakdown, but past expenses keep them. */
export async function setCategoryArchivedAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const archived = field(formData, "archived") === "true";
  const [result, t] = await Promise.all([
    setCategoryArchived(ctx, { categoryId: field(formData, "categoryId"), archived }),
    budgetMessages(),
  ]);
  if (!result.ok) return failureState(t, result);
  return { success: t(archived ? "success.archived" : "success.restored", { name: result.data.name }) };
}

export async function deleteCategoryAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([deleteCategory(ctx, field(formData, "categoryId")), budgetMessages()]);
  return result.ok ? { success: t("success.deleted", { name: result.data.name }) } : failureState(t, result);
}

// ── Assets ───────────────────────────────────────────────────────────────────

export async function addAssetAction(_previousState: AssetFormState, formData: FormData): Promise<AssetFormState> {
  const ctx = await requireHousehold();
  const values = fields(formData, ASSET_FIELDS);
  const [result, t] = await Promise.all([createAsset(ctx, values), budgetMessages()]);
  if (!result.ok) return failureState(t, result, { values });
  // Keep the type for the next one.
  return { success: t("success.assetAdded", { name: values.name }), values: { kind: values.kind } };
}

export async function updateAssetValueAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const input = { assetId: field(formData, "assetId"), value: field(formData, "value") };
  const [result, t] = await Promise.all([updateAssetValue(ctx, input), budgetMessages()]);
  return result.ok ? { success: t("success.saved") } : failureState(t, result, { single: true });
}

export async function deleteAssetAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([deleteAsset(ctx, field(formData, "assetId")), budgetMessages()]);
  return result.ok ? { success: t("success.assetDeleted", { name: result.data.name }) } : failureState(t, result);
}
