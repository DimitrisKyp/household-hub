// The connected banks on the Finances page (lib/services/bank.ts): the balances, the money gone out
// waiting for review, and connecting a bank. Server Components; the buttons are client ones.
import Link from "next/link";
import BankReview from "@/components/Bank/BankReview";
import BankSetup from "@/components/Bank/BankSetup";
import ClearBankQuery from "@/components/Bank/ClearBankQuery";
import RemoveBankButton from "@/components/Bank/RemoveBankButton";
import Panel from "@/components/Panel";
import Badge from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/Button";
import { dateLocale } from "@/i18n/config";
import type { Translator } from "@/i18n/translate";
import { formatMoney } from "@/lib/format";
import type { BankConnectionView } from "@/lib/services/bank";
import type { PreviewRow } from "@/lib/services/statement-import";

/** What api/bank/callback can report back (?problem=…). */
const PROBLEMS = ["startFailed", "stateMismatch", "cancelled", "noAccounts", "finishFailed"] as const;

/** Where the bank login starts (api/bank/connect). */
const connectHref = (bankName: string) => `/api/bank/connect?bank=${encodeURIComponent(bankName)}`;

type Display = { t: Translator; timezone: string; locale: string };

function dateTime(date: Date, { timezone, locale }: Display) {
  return new Intl.DateTimeFormat(dateLocale(locale), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(date);
}

function day(date: Date, { timezone, locale }: Display) {
  return new Intl.DateTimeFormat(dateLocale(locale), { day: "numeric", month: "long", year: "numeric", timeZone: timezone }).format(date);
}

/** The outcome of a bank login, from the address the callback sent the person to. */
export function BankNotices({ query, t }: { query: Record<string, string | string[] | undefined>; t: Translator }) {
  const problem = PROBLEMS.find(item => item === query.problem);
  const connected = typeof query.connected === "string" ? Number(query.connected) : NaN;
  if (problem) {
    return (
      <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/5 px-4 py-3 text-sm text-rose-200">
        {t(`problems.${problem}`)}
        <ClearBankQuery />
      </p>
    );
  }
  if (Number.isFinite(connected)) {
    return (
      <p role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/5 px-4 py-3 text-sm text-emerald-200">
        {t("connected", { count: connected })}
        <ClearBankQuery />
      </p>
    );
  }
  return null;
}

type AccountsPanelProps = Display & {
  connections: BankConnectionView[];
  enabled: boolean;
  /** Whether the household has set up its Enable Banking application (needed to reconnect). */
  setUp: boolean;
  canManage: boolean;
  /** Rows waiting in "From your bank" (0 for those who can't import). */
  pending: number;
};

/** Each connected bank with its accounts' balances; reconnect and remove for the owner. */
export function BankAccountsPanel({ connections, enabled, setUp, canManage, pending, ...display }: AccountsPanelProps) {
  const { t, locale } = display;
  return (
    <Panel title={t("accounts.title")} subtitle={t("accounts.subtitle")}>
      {!enabled ? (
        <div className="space-y-3 text-sm text-slate-300">
          <p>{t("notConfigured.body")}</p>
          <Link href="/transactions/import" className={buttonClasses({ variant: "secondary", size: "sm", className: "w-fit" })}>
            {t("notConfigured.import")}
          </Link>
        </div>
      ) : null}
      {enabled && !connections.length ? (
        <p className="text-sm text-slate-300">{canManage ? t("accounts.none") : t("connect.ownerOnly")}</p>
      ) : null}
      <ul className="space-y-4">
        {connections.map(connection => (
          <li key={connection.id} className="border-line rounded-xl border p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="flex flex-wrap items-center gap-2 font-semibold">
                  {connection.bankName}
                  {connection.state === "ended" ? <Badge tone="danger">{t("state.ended")}</Badge> : null}
                  {connection.state === "endingSoon" ? (
                    <Badge tone="warning">{t("state.endingSoon", { date: day(connection.validUntil, display) })}</Badge>
                  ) : null}
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  {connection.lastSyncedAt
                    ? t("accounts.synced", { time: dateTime(connection.lastSyncedAt, display) })
                    : t("accounts.neverSynced")}
                  {connection.lastError && connection.state !== "ended" ? ` · ${t("accounts.lastSyncFailed")}` : null}
                </p>
              </div>
              {canManage ? (
                <div className="flex flex-wrap items-center gap-2">
                  {enabled && setUp && connection.state !== "active" ? (
                    <a href={connectHref(connection.bankName)} className={buttonClasses({ size: "xs" })}>
                      {t("reconnect")}
                    </a>
                  ) : null}
                  <RemoveBankButton id={connection.id} bankName={connection.bankName} />
                </div>
              ) : null}
            </div>
            <ul className="mt-3 divide-y divide-white/5">
              {connection.accounts.map(account => (
                <li key={account.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <div>
                    <p className="text-sm text-slate-100">{account.name}</p>
                    {account.maskedIban ? <p className="text-xs text-slate-500">{account.maskedIban}</p> : null}
                  </div>
                  <p
                    className={`text-lg font-semibold ${account.balance !== null && account.balance < 0 ? "text-rose-200" : "text-white"}`}
                  >
                    {account.balance === null ? t("accounts.noBalance") : formatMoney(account.balance, account.currency, locale)}
                  </p>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {pending ? (
        <Link href="/transactions/import#from-your-bank" className="mt-3 inline-block text-sm text-cyan-300 hover:text-cyan-200">
          {t("accounts.toReview", { count: pending })}
        </Link>
      ) : null}
    </Panel>
  );
}

type ReviewPanelProps = {
  t: Translator;
  review: { rows: PreviewRow[]; otherCategoryId: string; earlier: number };
  /** Whether the earlier months' rows are listed too (?bank=all). */
  earlierShown: boolean;
  categories: { id: string; name: string }[];
  members: { id: string; name: string }[];
  currentUserId: string;
  currency: string;
};

/**
 * "From your bank": money gone out of the connected accounts, to import or dismiss. This month's
 * first; a link lists the earlier months' too.
 */
export function BankReviewPanel({ t, review, earlierShown, ...props }: ReviewPanelProps) {
  return (
    <Panel title={t("review.title")} subtitle={t("review.subtitle")}>
      <div id="from-your-bank" className="space-y-3">
        {review.rows.length ? (
          <BankReview rows={review.rows} otherCategoryId={review.otherCategoryId} {...props} />
        ) : (
          <p className="text-sm text-slate-300">{earlierShown ? t("review.empty") : t("review.emptyThisMonth")}</p>
        )}
        {review.earlier ? (
          <Link href="/transactions/import?bank=all#from-your-bank" className="inline-block text-sm text-cyan-300 hover:text-cyan-200">
            {t("review.showEarlier", { count: review.earlier })}
          </Link>
        ) : null}
      </div>
    </Panel>
  );
}

type ConnectPanelProps = {
  t: Translator;
  banks: string[];
  failed: boolean;
  /** The household's Enable Banking application's name, or null before it's set up. */
  appName: string | null;
  callbackUrl: string;
};

/**
 * Connecting a bank (owner). Before the household has its Enable Banking application: the optional
 * set-up (BankSetup). After: the banks not connected already (or whose consent ended), and the
 * application's name with Change and Remove.
 */
export function ConnectBankPanel({ t, banks, failed, appName, callbackUrl }: ConnectPanelProps) {
  return (
    <Panel title={t("connect.title")} subtitle={t("connect.subtitle")}>
      {appName ? (
        <>
          {failed ? (
            <p role="alert" className="text-sm text-rose-200">
              {t("connect.listFailed")}
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {banks.map(name => (
                <li key={name}>
                  <a href={connectHref(name)} className={buttonClasses({ variant: "secondary", size: "sm" })}>
                    {name}
                  </a>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs leading-5 text-slate-400">{t("connect.note")}</p>
        </>
      ) : null}
      {/* Always in this place, with or without an application: saving one re-renders the panel, and
          BankSetup keeps its state (the "Saved" message) only if React sees the same component here. */}
      <div className={appName ? "border-line mt-3 border-t pt-3" : ""}>
        <BankSetup callbackUrl={callbackUrl} appName={appName} />
      </div>
    </Panel>
  );
}
