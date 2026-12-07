"use server";

// Server Actions for "Signed-in devices" on the Account page. Which session is this browser's is
// read from its own cookie here on the server, never taken from the form.
import { getTranslations } from "@/i18n/server";
import { failureState } from "@/lib/action-state";
import { getSession, requireHousehold } from "@/lib/dal";
import { field, type FormState } from "@/lib/forms";
import { revokeMyOtherSessions, revokeMySession } from "@/lib/services/sessions";

/** This browser's session id; requireHousehold has already sent anyone without one to sign in. */
async function currentSessionId() {
  const current = await getSession();
  if (!current) throw new Error("No session");
  return current.session.id;
}

export async function revokeSessionAction(_previousState: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([
    revokeMySession(ctx, await currentSessionId(), field(formData, "sessionId")),
    getTranslations("account"),
  ]);
  return result.ok ? { success: t("sessions.signedOut") } : failureState(t, result);
}

export async function revokeOtherSessionsAction(): Promise<FormState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([revokeMyOtherSessions(ctx, await currentSessionId()), getTranslations("account")]);
  return result.ok ? { success: t("sessions.signedOutOthers", { count: result.data.count }) } : failureState(t, result);
}
