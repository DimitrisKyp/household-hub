"use client";

// "Signed-in devices": every browser the user is signed in on, with a Sign out for each other one
// and for all of them at once. Rows carry the session's id only (never its token: lib/services/sessions.ts).
import { useActionState } from "react";
import { InlineMessage } from "@/components/ui/Field";
import PendingSignal from "@/components/ui/PendingSignal";
import { useTranslations } from "@/i18n/client";
import { revokeOtherSessionsAction, revokeSessionAction } from "@/lib/actions/sessions";

/** One session as the Account page passes it, its texts ready to show. */
export type SessionItem = { id: string; label: string; detail: string; current: boolean };

const buttonClass = (pending: boolean) =>
  `rounded-lg border border-white/10 px-2.5 py-1 text-xs text-slate-300 transition hover:border-rose-400/50 hover:text-rose-200 ${
    pending ? "is-pending cursor-wait" : ""
  }`;

function SessionRow({ item }: { item: SessionItem }) {
  const [state, formAction, pending] = useActionState(revokeSessionAction, {});
  const t = useTranslations("account");

  return (
    <li className="rounded-xl border border-white/5 bg-white/5 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-white">
            {item.label}
            {item.current ? (
              <span className="ml-2 rounded-full bg-emerald-400/15 px-2 py-0.5 text-xs font-medium text-emerald-200">
                {t("sessions.thisDevice")}
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">{item.detail}</p>
        </div>
        {item.current ? null : (
          <form action={formAction} className="shrink-0">
            <input type="hidden" name="sessionId" value={item.id} />
            <button
              type="submit"
              disabled={pending}
              aria-busy={pending || undefined}
              aria-label={t("sessions.signOutItem", { device: item.label })}
              className={buttonClass(pending)}
            >
              {t("sessions.signOut")}
              {pending ? <PendingSignal /> : null}
            </button>
          </form>
        )}
      </div>
      <InlineMessage state={state.error ? state : null} />
    </li>
  );
}

export default function SessionsList({ sessions }: { sessions: SessionItem[] }) {
  const [state, formAction, pending] = useActionState(revokeOtherSessionsAction, {});
  const t = useTranslations("account");
  const others = sessions.filter(item => !item.current).length;

  return (
    // Closed at first, so the Account page still fits one screen; it stays open after a Sign out.
    <details className="group">
      <summary className="cursor-pointer text-sm text-cyan-300 hover:text-cyan-200">
        {t("sessions.show", { count: sessions.length })}
      </summary>
      <div className="mt-3 space-y-3">
        <ul aria-label={t("sessions.title")} className="space-y-2">
          {sessions.map(item => (
            <SessionRow key={item.id} item={item} />
          ))}
        </ul>
        {others > 0 ? (
          <form action={formAction}>
            <button type="submit" disabled={pending} aria-busy={pending || undefined} className={buttonClass(pending)}>
              {t("sessions.signOutOthers", { count: others })}
              {pending ? <PendingSignal /> : null}
            </button>
          </form>
        ) : (
          <p className="text-xs text-slate-400">{t("sessions.onlyThis")}</p>
        )}
        <InlineMessage state={state} />
        <p className="text-xs leading-5 text-slate-500">{t("sessions.delayNote")}</p>
      </div>
    </details>
  );
}
