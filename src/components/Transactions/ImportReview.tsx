"use client";

// Reviewing money gone out before it becomes expenses: which rows, their descriptions and categories,
// who paid. Used for a statement file (StatementImport) and for a connected bank's transactions
// (Bank/BankReview). Give it a new `key` when the rows change, so the choices start over.
import { useId, useMemo, useState, useTransition } from "react";
import Badge, { type BadgeTone } from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import TextField, { FormError, SelectField } from "@/components/ui/Field";
import { useLocale, useTranslations } from "@/i18n/client";
import type { ImportState } from "@/lib/actions/statement-import";
import { formatDay, formatMoney } from "@/lib/format";
import type { ImportInput, ImportResult, PreviewRow, PreviewStatus } from "@/lib/services/statement-import";

export type Option = { id: string; name: string };

type ImportReviewProps = {
  rows: PreviewRow[];
  otherCategoryId: string;
  categories: Option[];
  members: Option[];
  currentUserId: string;
  currency: string;
  importAction: (input: ImportInput) => Promise<ImportState>;
  onImported: (result: ImportResult) => void;
  /** Taking rows off the list without importing them (connected banks only). */
  dismissAction?: (keys: string[]) => Promise<{ error?: string }>;
};

/** What the person chose for one row. */
type Choice = { selected: boolean; title: string; categoryId: string };

const STATUS_TONES: Record<PreviewStatus, BadgeTone> = {
  new: "info",
  imported: "neutral",
  possibleDuplicate: "warning",
  closed: "neutral",
};
const STATUSES = Object.keys(STATUS_TONES) as PreviewStatus[];
const importable = (row: PreviewRow) => row.status === "new" || row.status === "possibleDuplicate";

function initialChoices(rows: PreviewRow[]) {
  return new Map(rows.map(row => [row.key, { selected: row.status === "new", title: row.title, categoryId: row.categoryId }]));
}

export default function ImportReview({
  rows,
  otherCategoryId,
  categories,
  members,
  currentUserId,
  currency,
  importAction,
  onImported,
  dismissAction,
}: ImportReviewProps) {
  const t = useTranslations("transactions");
  const locale = useLocale();
  const id = useId();
  const [choices, setChoices] = useState<Map<string, Choice>>(() => initialChoices(rows));
  const [paidBy, setPaidBy] = useState(currentUserId);
  const [bulkCategory, setBulkCategory] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [importing, startImporting] = useTransition();
  const [dismissing, startDismissing] = useTransition();
  // Only rows dated in this range are shown and imported (inclusive "YYYY-MM-DD"; "" = no limit).
  const [range, setRange] = useState({ from: rows[0]?.date ?? "", to: rows.at(-1)?.date ?? "" });

  const update = (key: string, change: Partial<Choice>) =>
    setChoices(current => {
      const next = new Map(current);
      const choice = next.get(key);
      if (choice) next.set(key, { ...choice, ...change });
      return next;
    });

  // Rows without a suggestion go to "Other"; when the household has none yet, it's offered as a new
  // category and created on import.
  const options = useMemo(
    () =>
      otherCategoryId && !categories.some(item => item.id === otherCategoryId)
        ? [...categories, { id: otherCategoryId, name: t("import.otherNew") }]
        : categories,
    [categories, otherCategoryId, t],
  );
  const visible = useMemo(
    () => rows.filter(row => (!range.from || row.date >= range.from) && (!range.to || row.date <= range.to)),
    [rows, range],
  );
  const selected = visible.filter(row => importable(row) && choices.get(row.key)?.selected);
  const missingCategory = selected.filter(row => !choices.get(row.key)?.categoryId).length;
  const total = selected.reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100;

  const applyBulkCategory = () => {
    if (!bulkCategory) return;
    setChoices(current => {
      const next = new Map(current);
      for (const row of selected) {
        const choice = next.get(row.key);
        if (choice) next.set(row.key, { ...choice, categoryId: bulkCategory });
      }
      return next;
    });
  };

  const setAll = (value: boolean) =>
    setChoices(current => {
      const next = new Map(current);
      for (const row of visible) if (importable(row)) next.set(row.key, { ...next.get(row.key)!, selected: value });
      return next;
    });

  const submit = () => {
    setError(null);
    const payload = {
      paidByUserId: paidBy,
      rows: selected.map(row => {
        const choice = choices.get(row.key)!;
        return { key: row.key, date: row.date, title: choice.title, amount: row.amount, categoryId: choice.categoryId };
      }),
    };
    startImporting(async () => {
      const state = await importAction(payload);
      if (state.error !== undefined) setError(state.error);
      else onImported(state.result);
    });
  };

  const dismiss = () => {
    if (!dismissAction) return;
    setError(null);
    startDismissing(async () => {
      const state = await dismissAction(selected.map(row => row.key));
      if (state.error) setError(state.error);
    });
  };

  if (!rows.length) return null;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3 md:items-end">
        <SelectField id={`${id}-payer`} label={t("import.paidBy")} value={paidBy} onChange={event => setPaidBy(event.target.value)}>
          <option value="">{t("import.notSet")}</option>
          {members.map(member => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          id={`${id}-bulk`}
          label={t("import.bulkCategory")}
          value={bulkCategory}
          onChange={event => setBulkCategory(event.target.value)}
        >
          <option value="">{t("import.choose")}</option>
          {options.map(item => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </SelectField>
        <Button variant="secondary" onClick={applyBulkCategory} disabled={!bulkCategory || !selected.length}>
          {t("import.applyBulk")}
        </Button>
      </div>

      <fieldset className="grid gap-3 md:grid-cols-3 md:items-end">
        <legend className="mb-2 text-sm text-slate-300">{t("import.dates.legend")}</legend>
        <TextField
          id={`${id}-from`}
          type="date"
          label={t("filters.from")}
          value={range.from}
          min={rows[0].date}
          max={range.to || rows[rows.length - 1].date}
          onChange={event => setRange(current => ({ ...current, from: event.target.value }))}
        />
        <TextField
          id={`${id}-to`}
          type="date"
          label={t("filters.to")}
          value={range.to}
          min={range.from || rows[0].date}
          max={rows[rows.length - 1].date}
          onChange={event => setRange(current => ({ ...current, to: event.target.value }))}
        />
        <p className="text-sm text-slate-400" aria-live="polite">
          {t("import.dates.showing", { shown: visible.length, count: rows.length })}
        </p>
      </fieldset>

      <div className="flex flex-wrap gap-2 text-xs">
        <Button variant="secondary" size="xs" onClick={() => setAll(true)}>
          {t("import.selectAll")}
        </Button>
        <Button variant="secondary" size="xs" onClick={() => setAll(false)}>
          {t("import.selectNone")}
        </Button>
      </div>

      {/* What each status badge means: the statuses in this list only. */}
      <dl aria-label={t("import.statusHelp.legend")} className="space-y-1 text-xs text-slate-400">
        {STATUSES.filter(status => rows.some(row => row.status === status)).map(status => (
          <div key={status} className="flex flex-wrap items-baseline gap-2">
            <dt>
              <Badge tone={STATUS_TONES[status]}>{t(`import.status.${status}`)}</Badge>
            </dt>
            <dd>{t(`import.statusHelp.${status}`)}</dd>
          </div>
        ))}
      </dl>

      <div className="border-line overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[44rem] text-sm">
          <caption className="sr-only">{t("import.tableCaption")}</caption>
          <thead className="bg-white/5 text-xs text-slate-400">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-medium">
                <span className="sr-only">{t("import.columns.import")}</span>
              </th>
              <th scope="col" className="px-3 py-2 text-left font-medium">
                {t("table.date")}
              </th>
              <th scope="col" className="px-3 py-2 text-left font-medium">
                {t("table.description")}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                {t("table.amount")}
              </th>
              <th scope="col" className="px-3 py-2 text-left font-medium">
                {t("table.category")}
              </th>
              <th scope="col" className="px-3 py-2 text-left font-medium">
                {t("import.columns.status")}
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map(row => {
              const choice = choices.get(row.key)!;
              const can = importable(row);
              const day = formatDay(row.date, locale);
              return (
                <tr key={row.key} className={`border-line border-t ${can ? "" : "text-slate-500"}`}>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={can && choice.selected}
                      disabled={!can}
                      onChange={event => update(row.key, { selected: event.target.checked })}
                      aria-label={t("import.importRow", { title: choice.title || row.description, date: day })}
                      className="h-4 w-4 accent-cyan-400"
                    />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{day}</td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      value={choice.title}
                      maxLength={120}
                      disabled={!can}
                      onChange={event => update(row.key, { title: event.target.value })}
                      aria-label={t("import.descriptionOf", { date: day, amount: formatMoney(row.amount, currency, locale) })}
                      className="w-full min-w-[12rem] rounded-lg border border-transparent bg-transparent px-2 py-1 outline-none hover:border-white/10 focus:border-cyan-400 disabled:hover:border-transparent"
                    />
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{formatMoney(row.amount, currency, locale)}</td>
                  <td className="px-3 py-2">
                    <select
                      value={choice.categoryId}
                      disabled={!can}
                      onChange={event => update(row.key, { categoryId: event.target.value })}
                      aria-label={t("import.categoryOf", { title: choice.title || row.description })}
                      aria-invalid={can && choice.selected && !choice.categoryId ? true : undefined}
                      className={`w-full min-w-[9rem] rounded-lg border bg-slate-950/60 px-2 py-1 outline-none focus:border-cyan-400 ${
                        can && choice.selected && !choice.categoryId ? "border-rose-400/70" : "border-line"
                      }`}
                    >
                      <option value="">{t("import.choose")}</option>
                      {options.map(item => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={STATUS_TONES[row.status]}>{t(`import.status.${row.status}`)}</Badge>
                    {row.status === "possibleDuplicate" && row.match ? (
                      <p className="mt-1 text-xs text-amber-200/80">{t("import.matches", { title: row.match })}</p>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <FormError message={error} />

      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <p className="text-sm text-slate-300" aria-live="polite">
          {missingCategory
            ? t("import.missingCategory", { count: missingCategory })
            : t("import.selectedSummary", { count: selected.length, total: formatMoney(total, currency, locale) })}
        </p>
        <div className="flex flex-wrap gap-2">
          {dismissAction ? (
            <Button
              variant="secondary"
              data-needs-connection
              onClick={dismiss}
              size="sm"
              pending={dismissing}
              disabled={!selected.length || importing}
            >
              {t("import.dismiss", { count: selected.length })}
            </Button>
          ) : null}
          <Button
            data-needs-connection
            onClick={submit}
            size="sm"
            pending={importing}
            disabled={!selected.length || missingCategory > 0 || dismissing}
          >
            {t("import.submit", { count: selected.length })}
          </Button>
        </div>
      </div>
    </div>
  );
}
