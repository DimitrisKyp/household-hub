"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/ui/Button";
import TextField, { FormError, FormSuccess } from "@/components/ui/Field";
import { useTranslations } from "@/i18n/client";
import { updateProfileAction } from "@/lib/actions/account";

export default function ProfileForm({ name, email }: { name: string; email: string }) {
  const [state, formAction, pending] = useActionState(updateProfileAction, { values: { name } });
  const t = useTranslations("account");
  const common = useTranslations("common");

  return (
    <form action={formAction} className="space-y-3" noValidate>
      <FormError message={state.error} />
      <FormSuccess message={state.success} />
      <TextField
        id="name"
        label={t("profile.name")}
        autoComplete="name"
        maxLength={100}
        defaultValue={state.values?.name}
        error={state.errors?.name}
      />
      {/* Can't be changed, so a line of text rather than a greyed-out field. */}
      <p className="text-sm text-slate-300">
        <span className="text-slate-400">{t("profile.email")}:</span> <span className="break-all text-white">{email}</span>
        <span className="block text-xs text-slate-500">{t("profile.emailHint")}</span>
      </p>
      <SubmitButton pending={pending} pendingText={common("saving")} block={false} size="sm">
        {t("profile.save")}
      </SubmitButton>
    </form>
  );
}
