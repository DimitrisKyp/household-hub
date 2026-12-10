"use client";

import Link from "next/link";
import DeleteExpenseButton from "@/components/Transactions/DeleteExpenseButton";
import EditExpenseButton, { type EditableExpense, type EditOptions } from "@/components/Transactions/EditExpenseButton";
import { useTranslations } from "@/i18n/client";
import { expenseName } from "@/lib/format";
import { sortHref, transactionsHref, type TransactionFilters, type TransactionSort } from "@/lib/transaction-filters";

/** An expense row as the Transactions page passes it, with its date and amount formatted. */
export type TransactionRow = Omit<EditableExpense, "title"> & {
  title: string;
  categoryName: string;
  paidByName: string | null;
  dayLabel: string;
  amountLabel: string;
  /** Whether the current user may delete this one (the "expense.delete" policy rule). */
  canDelete: boolean;
  /** Whether the current user may change this one (the "expense.update" policy rule). */
  canUpdate: boolean;
};

/** key: what the column sorts by (null: not sortable). labelKey: under "table" in the transactions messages. */
type Column = { key: TransactionSort | null; labelKey: string; align?: "right" };

const COLUMNS: Column[] = [
  { key: "date", labelKey: "date" },
  { key: "title", labelKey: "description" },
  { key: "category", labelKey: "category" },
  { key: null, labelKey: "paidBy" },
  { key: "amount", labelKey: "amount", align: "right" },
];

function SortHeader({ column, filters }: { column: Column; filters: TransactionFilters }) {
  const t = useTranslations("transactions");
  const label = t(`table.${column.labelKey}`);
  const align = column.align === "right" ? "text-right" : "text-left";
  if (!column.key) {
    return (
      <th scope="col" className={`px-3 py-2 font-medium ${align}`}>
        {label}
      </th>
    );
  }
  const active = filters.sort === column.key;
  const ariaSort = active ? (filters.dir === "asc" ? "ascending" : "descending") : "none";
  return (
    <th scope="col" aria-sort={ariaSort} className={`px-3 py-2 font-medium ${align}`}>
      <Link
        href={sortHref(filters, column.key)}
        className={`inline-flex items-center gap-1 transition hover:text-white ${active ? "text-cyan-200" : ""}`}
      >
        {label}
        <span aria-hidden="true" className="text-[10px]">
          {active ? (filters.dir === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </Link>
    </th>
  );
}

function Pagination({ filters, pageCount }: { filters: TransactionFilters; pageCount: number }) {
  const t = useTranslations("transactions");
  if (pageCount <= 1) return null;
  const linkClass = "rounded-lg border border-white/10 px-3 py-1.5 text-xs transition hover:border-cyan-400/40 hover:text-white";
  return (
    <nav aria-label={t("table.pages")} className="mt-4 flex items-center justify-between gap-3 text-sm text-slate-400">
      {filters.page > 1 ? (
        <Link href={transactionsHref(filters, { page: filters.page - 1 })} className={linkClass}>
          {t("table.newer")}
        </Link>
      ) : (
        <span />
      )}
      <span>{t("table.pageOf", { page: filters.page, pageCount })}</span>
      {filters.page < pageCount ? (
        <Link href={transactionsHref(filters, { page: filters.page + 1 })} className={linkClass}>
          {t("table.older")}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

type TransactionsTableProps = {
  rows: TransactionRow[];
  filters: TransactionFilters;
  pageCount: number;
  canEdit: boolean;
  /** Explain under the table which entries an editor may change or delete (owners may change any). */
  showDeleteRules: boolean;
  /** The choices in the Edit dialog. */
  editOptions: EditOptions;
};

export default function TransactionsTable({ rows, filters, pageCount, canEdit, showDeleteRules, editOptions }: TransactionsTableProps) {
  const t = useTranslations("transactions");
  if (!rows.length) {
    return <p className="rounded-xl border border-white/5 bg-white/5 px-4 py-6 text-center text-sm text-slate-400">{t("table.empty")}</p>;
  }

  return (
    <>
      <div className="relative overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full min-w-[40rem] text-sm">
          <thead className="bg-white/5 text-xs text-slate-400">
            <tr>
              {COLUMNS.map(column => (
                <SortHeader key={column.labelKey} column={column} filters={filters} />
              ))}
              {canEdit ? (
                <th scope="col" className="px-3 py-2">
                  <span className="sr-only">{t("table.actions")}</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {rows.map(row => (
              <tr key={row.id} className="hover:bg-white/5">
                <td className="px-3 py-2.5 whitespace-nowrap text-slate-400">{row.dayLabel}</td>
                <td className="max-w-[18rem] truncate px-3 py-2.5 font-medium text-white">{row.title}</td>
                <td className="px-3 py-2.5 text-slate-300">{row.categoryName}</td>
                <td className="px-3 py-2.5 text-slate-400">{row.paidByName ?? "—"}</td>
                <td className="px-3 py-2.5 text-right font-semibold whitespace-nowrap text-rose-200">{row.amountLabel}</td>
                {canEdit ? (
                  <td className="px-3 py-2.5 text-right">
                    {row.canUpdate || row.canDelete ? (
                      <div className="flex items-start justify-end gap-2">
                        {row.canUpdate ? (
                          <EditExpenseButton expense={row} label={expenseName(row.title, row.categoryName)} options={editOptions} />
                        ) : null}
                        {row.canDelete ? <DeleteExpenseButton id={row.id} title={expenseName(row.title, row.categoryName)} /> : null}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-500">{t("table.locked")}</span>
                    )}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {showDeleteRules ? <p className="mt-3 text-xs leading-5 text-slate-400">{t("table.deleteRules")}</p> : null}
      <Pagination filters={filters} pageCount={pageCount} />
    </>
  );
}
