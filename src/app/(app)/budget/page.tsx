import type { Metadata } from "next";
import Link from "next/link";
import { BankAccountsPanel, BankNotices, ConnectBankPanel } from "@/components/Bank/BankPanels";
import SyncBanksButton from "@/components/Bank/SyncBanksButton";
import RecurringItemsPanel from "@/components/Budget/RecurringItemsPanel";
import Panel from "@/components/Panel";
import { buttonClasses } from "@/components/ui/Button";
import Messages from "@/i18n/MessagesProvider";
import { getLocale, getTranslations } from "@/i18n/server";
import { totalBalances } from "@/lib/bank-sync";
import { recurringRow } from "@/lib/budget-view";
import { recurringTotals } from "@/lib/calculations";
import { requireHousehold } from "@/lib/dal";
import { formatMoney } from "@/lib/format";
import { can } from "@/lib/policy";
import { bankCallbackUrl, bankConnectionsEnabled, bankOverview, bankSetup, connectableBanks, pendingBankCount } from "@/lib/services/bank";
import { listMembers } from "@/lib/services/members";
import { listRecurringItems } from "@/lib/services/recurring";

export async function generateMetadata(): Promise<Metadata> {
  const [t, common] = await Promise.all([getTranslations("budget"), getTranslations("common")]);
  return { title: common("pageTitle", { page: t("metaTitle") }) };
}

// Finances: regular income, and the connected banks (balances, connecting one). The money gone out
// of them is reviewed on Transactions → Import (/transactions/import). Fixed bills and category
// limits are on the Spending page (/categories). The bank login sends the person back here
// (api/bank/callback), with ?connected=… or ?problem=….
export default async function BudgetPage({ searchParams }: PageProps<"/budget">) {
  const ctx = await requireHousehold();
  const { currency, timezone } = ctx;
  const canEdit = can(ctx.subject, "recurring.manage");
  const canManageBanks = can(ctx.subject, "bank.manage");
  const canSync = can(ctx.subject, "bank.sync");
  const canImport = can(ctx.subject, "expense.create");
  const enabled = bankConnectionsEnabled();
  const [locale, t, bankT, query] = await Promise.all([getLocale(), getTranslations("budget"), getTranslations("bank"), searchParams]);
  const money = (amount: number) => formatMoney(amount, currency, locale);

  const [recurring, members, connections, banks, pending, setup] = await Promise.all([
    listRecurringItems(ctx),
    canEdit ? listMembers(ctx) : [],
    bankOverview(ctx),
    enabled && canManageBanks ? connectableBanks(ctx) : { banks: [], failed: false },
    enabled && canImport ? pendingBankCount(ctx) : 0,
    enabled ? bankSetup(ctx) : null,
  ]);

  const income = recurring.filter(item => item.type === "income").map(item => recurringRow(item, t, money));
  const totals = recurringTotals(recurring);
  const left = totals.income - totals.expenses;
  const bankTotal = totalBalances(
    connections.flatMap(connection => connection.accounts),
    locale,
  );
  const connectedBanks = new Set(connections.filter(item => item.state !== "ended").map(item => item.bankName));
  const display = { t: bankT, timezone, locale };

  return (
    <Messages namespaces={["budget", "bank"]}>
      <div className="h-full overflow-y-auto px-3 pt-3 pb-20 text-white md:px-6">
        <main className="mx-auto flex w-full flex-col gap-4">
          <section className="rounded-2xl border border-white/10 bg-white/5 p-4 shadow-2xl shadow-black/20 md:p-5">
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="text-base font-semibold tracking-[0.35em] text-cyan-300 uppercase">{t("eyebrow")}</p>
                <h1 className="mt-3 text-2xl font-semibold tracking-tight md:text-4xl">{t("heading")}</h1>
                <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-300 sm:text-base">{canEdit ? t("introEdit") : t("introView")}</p>
              </div>
              <div className="flex flex-col items-start gap-3 md:items-end">
                <div className="flex flex-wrap gap-3">
                  <div className="rounded-xl border border-cyan-400/20 bg-cyan-400/10 px-4 py-2">
                    <p className="text-xs text-cyan-200">{t("leftAfterBills")}</p>
                    <p className={`text-xl leading-tight font-semibold ${left < 0 ? "text-rose-300" : ""}`}>
                      {t("perMonthAmount", { amount: money(left) })}
                    </p>
                  </div>
                  {bankTotal ? (
                    <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-2">
                      <p className="text-xs text-emerald-200">{bankT("totalLabel")}</p>
                      <p className="text-xl leading-tight font-semibold">{bankTotal}</p>
                    </div>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-start gap-3 md:justify-end">
                  {setup && canSync && connectedBanks.size ? <SyncBanksButton /> : null}
                  <Link href="/" className={buttonClasses({ variant: "secondary", size: "pill", className: "w-fit" })}>
                    {t("backToDashboard")}
                  </Link>
                </div>
              </div>
            </div>
          </section>

          <BankNotices query={query} t={bankT} />

          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Panel title={t("recurring.incomeTitle")} subtitle={t("recurring.incomeSubtitle")}>
              <RecurringItemsPanel
                type="income"
                totalLabel={money(totals.income)}
                items={income}
                members={members.map(({ userId, name }) => ({ userId, name }))}
                canEdit={canEdit}
              />
            </Panel>
            {/* Connecting sits under the balances, so the right column fills up like the left. */}
            <div className="flex flex-col gap-4">
              <BankAccountsPanel
                connections={connections}
                enabled={enabled}
                setUp={Boolean(setup)}
                canManage={canManageBanks}
                pending={pending}
                {...display}
              />
              {enabled && canManageBanks ? (
                <ConnectBankPanel
                  t={bankT}
                  banks={banks.banks.filter(name => !connectedBanks.has(name))}
                  failed={banks.failed}
                  appName={setup?.appName ?? null}
                  callbackUrl={bankCallbackUrl()}
                />
              ) : null}
            </div>
          </div>
        </main>
      </div>
    </Messages>
  );
}
