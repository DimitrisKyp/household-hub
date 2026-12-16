"use client";

// "Sync now": the latest balances and transactions from every connected bank.
import { useState, useTransition } from "react";
import Button from "@/components/ui/Button";
import { useTranslations } from "@/i18n/client";
import { syncBanksAction } from "@/lib/actions/bank";

export default function SyncBanksButton() {
  const t = useTranslations("bank");
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  const sync = () =>
    startTransition(async () => {
      const state = await syncBanksAction();
      if (state.error !== undefined) setMessage({ text: state.error, error: true });
      else if (state.failed) setMessage({ text: t("sync.failed", { count: state.failed }), error: true });
      else setMessage({ text: t("sync.done"), error: false });
    });

  return (
    <div className="flex flex-col items-start gap-1 md:items-end">
      <Button variant="secondary" size="pill" data-needs-connection onClick={sync} pending={pending}>
        {t("sync.button")}
      </Button>
      <p role="status" className={`text-xs ${message?.error ? "text-rose-300" : "text-slate-400"}`}>
        {message?.text}
      </p>
    </div>
  );
}
