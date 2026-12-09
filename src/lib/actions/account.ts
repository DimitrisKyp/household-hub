"use server";

// Server Actions for the Account page: your name, language and theme, and (owner only) the
// household settings. chooseLanguageAction also serves the sign-in pages.
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type * as z from "zod";
import { isLocale } from "@/i18n/config";
import { getTranslations, rememberLocale } from "@/i18n/server";
import { failureState } from "@/lib/action-state";
import { auth } from "@/lib/auth";
import { getMembership, getSession, requireHousehold, requireUser } from "@/lib/dal";
import { field, fields, type FormState } from "@/lib/forms";
import { publish } from "@/lib/live";
import { isTheme, rememberTheme, type Theme } from "@/lib/preferences";
import { updateHouseholdSettings, type householdSettingsSchema } from "@/lib/services/households";
import { saveLocale, saveTheme } from "@/lib/services/users";
import { removeAvatar, saveAvatar } from "@/lib/services/avatars";
import type { Locale } from "@/i18n/config";

const MAX_NAME_LENGTH = 100;
const HOUSEHOLD_FIELDS = ["name", "currency", "timezone"] as const;

export type ThemeFormState = FormState & { theme?: Theme };
export type LanguageFormState = FormState & { locale?: Locale };
export type ProfileFormState = FormState<{ name: string }>;
export type HouseholdSettings = Record<keyof z.input<typeof householdSettingsSchema>, string>;
export type HouseholdFormState = FormState<HouseholdSettings>;

export async function updateThemeAction(_previousState: ThemeFormState, formData: FormData): Promise<ThemeFormState> {
  const user = await requireUser();
  const t = await getTranslations("account");
  const theme = field(formData, "theme");
  if (!isTheme(theme)) return { error: t("appearance.chooseTheme") };
  await saveTheme(user.id, theme);
  await rememberTheme(theme);
  revalidatePath("/", "layout");
  return { success: t("appearance.themeSaved"), theme };
}

/** Account page: saves the language to the account (so other devices get it at sign-in) and this browser. */
export async function updateLanguageAction(_previousState: LanguageFormState, formData: FormData): Promise<LanguageFormState> {
  const user = await requireUser();
  const locale = field(formData, "locale");
  if (!isLocale(locale)) return { error: (await getTranslations("account"))("appearance.chooseLanguage") };
  await saveLocale(user.id, locale);
  await rememberLocale(locale);
  revalidatePath("/", "layout");
  // Confirmed in the new language, like the rest of the page after this.
  return { success: (await getTranslations("account", locale))("appearance.languageSaved"), locale };
}

/** Language links on the sign-in pages: this browser only, plus the account if someone is signed in. */
export async function chooseLanguageAction(formData: FormData) {
  const locale = field(formData, "locale");
  if (!isLocale(locale)) return;
  await rememberLocale(locale);
  const session = await getSession();
  if (session?.user) await saveLocale(session.user.id, locale);
  revalidatePath("/", "layout");
}

export async function updateProfileAction(_previousState: ProfileFormState, formData: FormData): Promise<ProfileFormState> {
  const user = await requireUser();
  const t = await getTranslations("account");
  const values = { name: field(formData, "name") };
  if (!values.name) return { values, errors: { name: t("profile.nameMissing") } };
  if (values.name.length > MAX_NAME_LENGTH) return { values, errors: { name: t("profile.nameTooLong") } };

  await auth.api.updateUser({ body: { name: values.name }, headers: await headers() });
  revalidatePath("/", "layout");
  // Your name appears on other people's pages (members, who paid), so refresh theirs too.
  const membership = await getMembership(user.id);
  if (membership) await publish({ householdId: membership.householdId, kind: "members", actorId: user.id });
  return { success: t("profile.saved"), values };
}

export async function updateHouseholdAction(_previousState: HouseholdFormState, formData: FormData): Promise<HouseholdFormState> {
  const ctx = await requireHousehold();
  const values: HouseholdSettings = fields(formData, HOUSEHOLD_FIELDS);
  const [result, t] = await Promise.all([updateHouseholdSettings(ctx, values), getTranslations("account")]);
  if (!result.ok) return failureState(t, result, { values });
  return { success: t("household.saved"), values };
}

export type PhotoState = { error?: string; success?: string };

/** formData: "photo", already cropped and resized by the browser (components/Account/PhotoForm.tsx). */
export async function uploadPhotoAction(formData: FormData): Promise<PhotoState> {
  const user = await requireUser();
  const t = await getTranslations("account");
  const photo = formData.get("photo");
  if (!(photo instanceof File)) return { error: t("photo.errors.empty") };
  const result = await saveAvatar(user.id, photo);
  if (!result.ok) return { error: result.code === "invalid" ? t("photo.errors.type") : t(result.message.key) };
  revalidatePath("/", "layout");
  return { success: t("photo.saved") };
}

export async function removePhotoAction(): Promise<PhotoState> {
  const user = await requireUser();
  const t = await getTranslations("account");
  await removeAvatar(user.id);
  revalidatePath("/", "layout");
  return { success: t("photo.removed") };
}
