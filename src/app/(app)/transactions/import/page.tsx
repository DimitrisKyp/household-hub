import type { Metadata } from "next";
import Link from "next/link";
import Panel from "@/components/Panel";
import { BankReviewPanel } from "@/components/Bank/BankPanels";
import StatementImport from "@/components/Transactions/StatementImport";
import { buttonClasses } from "@/components/ui/Button";
import Messages from "@/i18n/MessagesProvider";
import { getTranslations } from "@/i18n/server";
import { requireHousehold } from "@/lib/dal";
import { can } from "@/lib/policy";
import { bankConnectionsEnabled, bankOverview, bankReview } from "@/lib/services/bank";
import { listCategories } from "@/lib/services/categories";
import { listMembers } from "@/lib/services/members";
import { MAX_STATEMENT_BYTES } from "@/lib/statement-file";

export async function generateMetadata(): Promise<Metadata> {
  const [t, common] = await Promise.all([getTranslations("transactions"), getTranslations("common")]);
  return { title: common("pageTitle", { page: t("import.metaTitle") }) };
}

// Importing expenses: from a connected bank ("From your bank", this month's first; ?bank=all for the
// earlier ones too), or from a statement file.
export default async function ImportStatementPage({ searchParams }: PageProps<"/transactions/import">) {
  const ctx = await requireHousehold();
  const [t, bankT, query] = await Promise.all([getTranslations("transactions"), getTranslations("bank"), searchParams]);
  const canImport = can(ctx.subject, "expense.create");
  const earlierShown = query.bank === "all";
  const [categories, members, connections] = canImport
    ? await Promise.all([listCategories(ctx), listMembers(ctx), bankConnectionsEnabled() ? bankOverview(ctx) : []])
    : [[], [], []];
  // Only once a bank is connected: before that, its place is on Finances.
  const review = connections.length ? await bankReview(ctx, { earlierToo: earlierShown }) : null;

  return (
    <Messages namespaces={["transactions", "bank"]}>
      <div className="h-full overflow-y-auto px-3 pt-3 pb-20 text-white md:px-6">
        <main className="mx-auto flex w-full flex-col gap-4">
          <section className="rounded-2xl border border-white/10 bg-white/5 p-4 shadow-2xl shadow-black/20 md:p-5">
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="text-base font-semibold tracking-[0.35em] text-cyan-300 uppercase">{t("eyebrow")}</p>
                <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-4xl">{t("import.heading")}</h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">{t("import.intro")}</p>
              </div>
              <Link href="/transactions" className={buttonClasses({ variant: "secondary", size: "pill", className: "w-fit" })}>
                {t("import.back")}
              </Link>
            </div>
          </section>

          {review ? (
            <BankReviewPanel
              t={bankT}
              review={review}
              earlierShown={earlierShown}
              categories={categories.map(({ id, name }) => ({ id, name }))}
              members={members.map(({ userId, name }) => ({ id: userId, name }))}
              currentUserId={ctx.user.id}
              currency={ctx.currency}
            />
          ) : null}

          <Panel title={t("import.panelTitle")} subtitle={t("import.panelSubtitle")}>
            {canImport ? (
              <StatementImport
                categories={categories.map(({ id, name }) => ({ id, name }))}
                members={members.map(({ userId, name }) => ({ id: userId, name }))}
                currentUserId={ctx.user.id}
                currency={ctx.currency}
                maxBytes={MAX_STATEMENT_BYTES}
              />
            ) : (
              <p className="text-sm text-slate-300">{t("import.viewerNote")}</p>
            )}
          </Panel>
        </main>
      </div>
    </Messages>
  );
}
