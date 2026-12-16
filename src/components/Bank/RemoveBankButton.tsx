"use client";

// Removing a bank connection (owner): ends the consent at the bank. Imported expenses stay.
import { useState, useTransition } from "react";
import { useConfirm } from "@/components/ui/ConfirmProvider";
import PendingSignal from "@/components/ui/PendingSignal";
import { useTranslations } from "@/i18n/client";
import { removeBankAction } from "@/lib/actions/bank";

export default function RemoveBankButton({ id, bankName }: { id: string; bankName: string }) {
  const t = useTranslations("bank");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const confirm = useConfirm();

  const remove = async () => {
    if (!(await confirm({ title: t("remove.confirm", { bank: bankName }), confirmLabel: t("remove.button") }))) return;
    startTransition(async () => {
      const state = await removeBankAction(id);
      setError(state.error ?? null);
    });
  };

  return (
    <div>
      <button
        type="button"
        data-needs-connection
        onClick={remove}
        disabled={pending}
        aria-busy={pending || undefined}
        aria-label={t("remove.label", { bank: bankName })}
        className={`cursor-pointer rounded-lg border border-white/10 px-2 py-1 text-xs text-slate-400 transition hover:border-rose-400/50 hover:text-rose-200 ${pending ? "is-pending cursor-wait" : ""}`}
      >
        {t("remove.button")}
        {pending ? <PendingSignal /> : null}
      </button>
      {error ? (
        <p role="alert" className="mt-1 text-xs text-rose-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
