"use client";

// Importing a bank statement: pick the file, check the preview (which rows, their descriptions and
// categories), then import. The file is read on the server (previewStatementAction); nothing is
// saved until "Import".
import Link from "next/link";
import { useId, useMemo, useState, useTransition } from "react";
import Badge, { type BadgeTone } from "@/components/ui/Badge";
import Button, { buttonClasses } from "@/components/ui/Button";
import TextField, { FormError, FormSuccess, SelectField } from "@/components/ui/Field";
import { useLocale, useTranslations } from "@/i18n/client";
import { importStatementAction, previewStatementAction } from "@/lib/actions/statement-import";
import { formatDay, formatMoney } from "@/lib/format";
import type { ImportResult, PreviewRow, PreviewStatus, StatementPreview } from "@/lib/services/statement-import";
import type { StatementMapping } from "@/lib/statement-import";

type Option = { id: string; name: string };

type StatementImportProps = {
  categories: Option[];
  members: Option[];
  currentUserId: string;
  currency: string;
  maxBytes: number;
};

/** What the person chose for one row. */
type Choice = { selected: boolean; title: string; categoryId: string };

const STATUS_TONES: Record<PreviewStatus, BadgeTone> = {
  new: "info",
  imported: "neutral",
  possibleDuplicate: "warning",
  closed: "neutral",
};
const importable = (row: PreviewRow) => row.status === "new" || row.status === "possibleDuplicate";

function initialChoices(rows: PreviewRow[]) {
  return new Map(rows.map(row => [row.key, { selected: row.status === "new", title: row.title, categoryId: row.categoryId }]));
}

export default function StatementImport({ categories, members, currentUserId, currency, maxBytes }: StatementImportProps) {
  const t = useTranslations("transactions");
  const locale = useLocale();
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  const [choices, setChoices] = useState<Map<string, Choice>>(new Map());
  const [paidBy, setPaidBy] = useState(currentUserId);
  const [bulkCategory, setBulkCategory] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [reading, startReading] = useTransition();
  const [importing, startImporting] = useTransition();
  // Only rows dated in this range are shown and imported (inclusive "YYYY-MM-DD"; "" = no limit).
  const [range, setRange] = useState({ from: "", to: "" });

  const read = (chosen: File, mapping: StatementMapping | null) => {
    setError(null);
    setResult(null);
    if (chosen.size > maxBytes) {
      setError(t("import.errors.tooBig"));
      return;
    }
    const formData = new FormData();
    formData.set("file", chosen);
    if (mapping) formData.set("mapping", JSON.stringify(mapping));
    startReading(async () => {
      const state = await previewStatementAction(formData);
      if (state.error !== undefined) {
        setError(state.error);
        return;
      }
      setPreview(state.preview);
      setChoices(initialChoices(state.preview.rows));
      const dates = state.preview.rows.map(row => row.date);
      setRange({ from: dates[0] ?? "", to: dates.at(-1) ?? "" });
    });
  };

  const update = (key: string, change: Partial<Choice>) =>
    setChoices(current => {
      const next = new Map(current);
      const choice = next.get(key);
      if (choice) next.set(key, { ...choice, ...change });
      return next;
    });

  const rows = useMemo(() => preview?.rows ?? [], [preview]);
  // Rows without a suggestion go to "Other"; when the household has none yet, it's offered as a new
  // category and created on import.
  const options = useMemo(() => {
    const otherId = preview?.otherCategoryId;
    return otherId && !categories.some(item => item.id === otherId)
      ? [...categories, { id: otherId, name: t("import.otherNew") }]
      : categories;
  }, [categories, preview, t]);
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
        if (choice && !choice.categoryId) next.set(row.key, { ...choice, categoryId: bulkCategory });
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
      const state = await importStatementAction(payload);
      if (state.error !== undefined) {
        setError(state.error);
        return;
      }
      setResult(state.result);
      setPreview(null);
      setFile(null);
    });
  };

  if (result) {
    return (
      <div className="space-y-4">
        <FormSuccess
          message={[
            t("import.done.imported", { count: result.imported }),
            result.alreadyImported ? t("import.done.alreadyImported", { count: result.alreadyImported }) : null,
            result.closed ? t("import.done.closed", { count: result.closed }) : null,
          ]
            .filter(Boolean)
            .join(" ")}
        />
        <div className="flex flex-wrap gap-3">
          <Link href="/transactions" className={buttonClasses({ size: "sm" })}>
            {t("import.done.view")}
          </Link>
          <Button variant="secondary" size="sm" onClick={() => setResult(null)}>
            {t("import.done.another")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <form
        onSubmit={event => {
          event.preventDefault();
          if (file) read(file, null);
        }}
      >
        <label htmlFor={`${id}-file`} className="mb-1 block text-sm text-slate-300">
          {t("import.file")}
        </label>
        {/* The file and its button on one row; the hint below both. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
          <input
            id={`${id}-file`}
            type="file"
            accept=".csv,.txt,.xlsx,.xls,.htm,.html"
            aria-describedby={`${id}-file-hint`}
            onChange={event => {
              setFile(event.target.files?.[0] ?? null);
              setPreview(null);
              setError(null);
            }}
            className="rounded-control border-line min-w-0 flex-1 border bg-slate-950/60 px-4 py-2.5 text-sm text-slate-200 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-slate-100"
          />
          <Button type="submit" size="sm" className="shrink-0" disabled={!file} pending={reading}>
            {t("import.read")}
          </Button>
        </div>
        <p id={`${id}-file-hint`} className="mt-1 text-xs text-slate-500">
          {t("import.fileHint")}
        </p>
      </form>

      <FormError message={error} />

      {preview ? (
        <PreviewSection preview={preview} file={file} reading={reading} onRemap={mapping => file && read(file, mapping)}>
          {rows.length ? (
            <>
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
                <Button variant="secondary" size="sm" onClick={applyBulkCategory} disabled={!bulkCategory || !missingCategory}>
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

              <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                <p className="text-sm text-slate-300" aria-live="polite">
                  {missingCategory
                    ? t("import.missingCategory", { count: missingCategory })
                    : t("import.selectedSummary", { count: selected.length, total: formatMoney(total, currency, locale) })}
                </p>
                <Button onClick={submit} size="sm" pending={importing} disabled={!selected.length || missingCategory > 0}>
                  {t("import.submit", { count: selected.length })}
                </Button>
              </div>
            </>
          ) : null}
        </PreviewSection>
      ) : null}
    </div>
  );
}

/** What was found in the file, and the columns it was read with (correctable). */
function PreviewSection({
  preview,
  file,
  reading,
  onRemap,
  children,
}: {
  preview: StatementPreview;
  file: File | null;
  reading: boolean;
  onRemap: (mapping: StatementMapping) => void;
  children: React.ReactNode;
}) {
  const t = useTranslations("transactions");
  const locale = useLocale();
  const { rows, moneyIn, columns, mapping } = preview;
  const counts = rows.reduce<Record<PreviewStatus, number>>((sum, row) => ({ ...sum, [row.status]: sum[row.status] + 1 }), {
    new: 0,
    imported: 0,
    possibleDuplicate: 0,
    closed: 0,
  });

  const lines = [
    rows.length
      ? t("import.found", { count: rows.length, from: formatDay(rows[0].date, locale), to: formatDay(rows[rows.length - 1].date, locale) })
      : t("import.nothingOut"),
    moneyIn ? t("import.moneyIn", { count: moneyIn }) : null,
    counts.imported ? t("import.alreadyThere", { count: counts.imported }) : null,
    counts.possibleDuplicate ? t("import.possibleDuplicates", { count: counts.possibleDuplicate }) : null,
    counts.closed ? t("import.closedRows", { count: counts.closed }) : null,
  ].filter(Boolean);

  return (
    <section className="space-y-4" aria-label={t("import.previewLabel", { file: file?.name ?? "" })}>
      <div role="status" className="space-y-1 rounded-xl border border-cyan-400/20 bg-cyan-400/5 px-4 py-3 text-sm text-slate-200">
        {lines.map(line => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <ColumnsEditor key={JSON.stringify(mapping)} columns={columns} mapping={mapping} reading={reading} onApply={onRemap} />
      {children}
    </section>
  );
}

/**
 * The columns the file was read with; "Read again" with corrected ones. Date, description, amount,
 * and optionally the column saying whether each amount is a charge or a credit (Χ/Π). Statements
 * with separate charge and credit columns are recognised by themselves; then those two are shown.
 */
function ColumnsEditor({
  columns,
  mapping,
  reading,
  onApply,
}: {
  columns: string[];
  mapping: StatementMapping;
  reading: boolean;
  onApply: (mapping: StatementMapping) => void;
}) {
  const t = useTranslations("transactions");
  const id = useId();
  const [draft, setDraft] = useState(mapping);
  const split = draft.debit !== null && draft.credit !== null;
  const name = (index: number | null) => (index === null ? "" : columns[index] || t("import.columnN", { n: index + 1 }));
  const columnOptions = columns.map((label, index) => (
    <option key={index} value={index}>
      {label || t("import.columnN", { n: index + 1 })}
    </option>
  ));
  const pick = (key: keyof StatementMapping) => (event: React.ChangeEvent<HTMLSelectElement>) =>
    setDraft(current => ({ ...current, [key]: event.target.value === "" ? null : Number(event.target.value) }));

  const summary = split
    ? t("import.mapping.summarySplit", {
        date: name(mapping.date),
        description: name(mapping.description),
        debit: name(mapping.debit),
        credit: name(mapping.credit),
      })
    : t(mapping.sign === null ? "import.mapping.summary" : "import.mapping.summarySign", {
        date: name(mapping.date),
        description: name(mapping.description),
        amount: name(mapping.amount),
        sign: name(mapping.sign),
      });

  return (
    <details className="border-line rounded-xl border px-4 py-3 text-sm">
      <summary className="cursor-pointer text-slate-300">
        {summary} <span className="text-cyan-300">{t("import.mapping.change")}</span>
      </summary>
      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <SelectField id={`${id}-date`} label={t("import.mapping.date")} value={draft.date} onChange={pick("date")}>
          {columnOptions}
        </SelectField>
        <SelectField
          id={`${id}-description`}
          label={t("import.mapping.description")}
          value={draft.description}
          onChange={pick("description")}
        >
          {columnOptions}
        </SelectField>
        {split ? (
          <>
            <SelectField id={`${id}-debit`} label={t("import.mapping.debit")} value={draft.debit ?? ""} onChange={pick("debit")}>
              {columnOptions}
            </SelectField>
            <SelectField id={`${id}-credit`} label={t("import.mapping.credit")} value={draft.credit ?? ""} onChange={pick("credit")}>
              {columnOptions}
            </SelectField>
          </>
        ) : (
          <>
            <SelectField id={`${id}-amount`} label={t("import.mapping.amount")} value={draft.amount ?? ""} onChange={pick("amount")}>
              {columnOptions}
            </SelectField>
            <SelectField id={`${id}-sign`} label={t("import.mapping.sign")} value={draft.sign ?? ""} onChange={pick("sign")}>
              <option value="">{t("import.mapping.noSign")}</option>
              {columnOptions}
            </SelectField>
          </>
        )}
      </div>
      {split ? null : <p className="mt-2 text-xs text-slate-400">{t("import.mapping.signHint")}</p>}
      <Button variant="secondary" size="sm" className="mt-3" pending={reading} onClick={() => onApply(draft)}>
        {t("import.mapping.apply")}
      </Button>
    </details>
  );
}
