"use server";

// Server Actions for household members and invitations. FormData in, FormState out; managing
// members (owner-only, see lib/policy.ts) is in lib/services/members.ts. Accepting an invite is
// open to whoever holds the link (lib/services/invites.ts).
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type * as z from "zod";
import { getTranslations } from "@/i18n/server";
import { failureState } from "@/lib/action-state";
import { auth } from "@/lib/auth";
import { requireHousehold, requireUser } from "@/lib/dal";
import { field, fields, isUniqueViolation, passwordField, type FormState } from "@/lib/forms";
import { breachedPasswordError, translatedPasswordErrors } from "@/lib/password-errors";
import { acceptInviteAsExistingUser, acceptInviteAsNewUser, InviteError } from "@/lib/services/invites";
import { changeMemberRole, inviteMember, removeMember, resendInvite, revokeInvite, type inviteSchema } from "@/lib/services/members";

const MAX_NAME_LENGTH = 100;
const INVITE_FIELDS = ["email", "role"] as const;

export type InviteFormState = FormState<Record<keyof z.input<typeof inviteSchema>, string>>;
export type AcceptInviteFormState = FormState<{ name: string }>;

const memberMessages = () => getTranslations("members");

export async function inviteMemberAction(_previousState: InviteFormState, formData: FormData): Promise<InviteFormState> {
  const ctx = await requireHousehold();
  const values = fields(formData, INVITE_FIELDS);
  values.email = values.email.toLowerCase();
  const [result, t] = await Promise.all([inviteMember(ctx, values), memberMessages()]);
  if (!result.ok) return failureState(t, result, { values });
  // Clear the email after a success; keep what was typed after an error.
  return { success: t("success.inviteSent", { email: result.data.email }), values: { email: "", role: values.role } };
}

export async function resendInviteAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([resendInvite(ctx, field(formData, "inviteId")), memberMessages()]);
  return result.ok ? { success: t("success.inviteSent", { email: result.data.email }) } : failureState(t, result);
}

export async function revokeInviteAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([revokeInvite(ctx, field(formData, "inviteId")), memberMessages()]);
  return result.ok ? { success: t("success.inviteCancelled") } : failureState(t, result);
}

export async function changeMemberRoleAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const input = { memberId: field(formData, "memberId"), role: field(formData, "role") };
  const [result, t, common] = await Promise.all([changeMemberRole(ctx, input), memberMessages(), getTranslations("common")]);
  return result.ok ? { success: t("success.roleChanged", { role: common(`roles.${result.data.role}`) }) } : failureState(t, result);
}

export async function removeMemberAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([removeMember(ctx, field(formData, "memberId")), memberMessages()]);
  return result.ok ? { success: t("success.removed", { name: result.data.name ?? t("success.theMember") }) } : failureState(t, result);
}

/** Invite link, new person: choose a name and password, join, and get signed in. */
export async function acceptInviteWithNewAccountAction(
  _previousState: AcceptInviteFormState,
  formData: FormData,
): Promise<AcceptInviteFormState> {
  const token = field(formData, "token");
  const values = { name: field(formData, "name") };
  const password = passwordField(formData, "password");

  const t = await memberMessages();
  const authT = await getTranslations("auth");
  const errors = translatedPasswordErrors(authT, password, passwordField(formData, "confirmPassword"));
  if (!values.name) errors.name = t("errors.nameMissing");
  else if (values.name.length > MAX_NAME_LENGTH) errors.name = t("errors.nameTooLong");
  if (Object.keys(errors).length) return { errors, values };
  const breached = await breachedPasswordError(authT, password);
  if (breached) return { errors: { password: breached }, values };

  let email: string;
  try {
    ({ email } = await acceptInviteAsNewUser({ token, name: values.name, password }));
  } catch (error) {
    if (error instanceof InviteError) return { values, error: error.message };
    if (isUniqueViolation(error)) {
      return { values, error: t("errors.accountExists") };
    }
    console.error("Accepting invite failed", error);
    return { values, error: t("errors.createFailed") };
  }

  let signedIn = true;
  try {
    await auth.api.signInEmail({ body: { email, password, rememberMe: true }, headers: await headers() });
  } catch (error) {
    // The account exists and they're in the household; they can sign in by hand.
    console.error("Sign-in after accepting invite failed", error);
    signedIn = false;
  }
  redirect(signedIn ? "/" : "/sign-in");
}

/** Invite link, already signed in with the invited email. */
export async function acceptInviteAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const signedInUser = await requireUser();
  try {
    await acceptInviteAsExistingUser({ token: field(formData, "token"), userId: signedInUser.id, email: signedInUser.email });
  } catch (error) {
    if (error instanceof InviteError) return { error: error.message };
    console.error("Accepting invite failed", error);
    return { error: (await memberMessages())("errors.acceptFailed") };
  }
  redirect("/");
}
