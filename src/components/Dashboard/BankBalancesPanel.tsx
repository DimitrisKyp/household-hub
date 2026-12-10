// The connected bank accounts' balances on the dashboard (lib/services/bank.ts), with a nudge to
// reconnect a bank whose consent is ending. Shown only once a bank is connected.
import Link from "next/link";
import Panel from "@/components/Panel";
import Badge from "@/components/ui/Badge";
import type { Translator } from "@/i18n/translate";
import { totalBalances } from "@/lib/bank-sync";
import { formatMoney } from "@/lib/format";
import type { BankConnectionView } from "@/lib/services/bank";

type BankBalancesPanelProps = { connections: BankConnectionView[]; pending: number; t: Translator; locale: string };

export default function BankBalancesPanel({ connections, pending, t, locale }: BankBalancesPanelProps) {
  const accounts = connections.flatMap(connection => connection.accounts.map(account => ({ ...account, bankName: connection.bankName })));
  const needsReconnect = connections.filter(connection => connection.state !== "active").map(connection => connection.bankName);
  const total = totalBalances(accounts, locale);

  return (
    <Panel title={t("bank.title")} subtitle={total ? t("bank.total", { total }) : undefined}>
      {needsReconnect.length ? (
        <p className="mb-3 flex flex-wrap items-center gap-2 text-xs text-amber-200">
          <Badge tone="warning">{t("bank.reconnectBadge")}</Badge>
          {t("bank.reconnect", { banks: needsReconnect.join(", ") })}
        </p>
      ) : null}
      <ul className="divide-y divide-white/5">
        {accounts.map(account => (
          <li key={account.id} className="flex items-baseline justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm text-slate-100">{account.name}</p>
              <p className="truncate text-xs text-slate-500">{[account.bankName, account.maskedIban].filter(Boolean).join(" · ")}</p>
            </div>
            <p className={`shrink-0 font-semibold ${account.balance !== null && account.balance < 0 ? "text-rose-200" : "text-white"}`}>
              {account.balance === null ? "—" : formatMoney(account.balance, account.currency, locale)}
            </p>
          </li>
        ))}
      </ul>
      <Link
        href={pending ? "/transactions/import#from-your-bank" : "/budget"}
        className="mt-3 inline-block text-sm text-cyan-300 hover:text-cyan-200"
      >
        {pending ? t("bank.toReview", { count: pending }) : t("bank.open")}
      </Link>
    </Panel>
  );
}
