"use client";

// Importing a bank statement: pick the file, check the preview (which rows, their descriptions and
// categories), then import. The file is read on the server (previewStatementAction); nothing is
// saved until "Import".
import Link from "next/link";
import { useId, useState, useTransition } from "react";
import ImportReview, { type Option } from "@/components/Transactions/ImportReview";
import Button, { buttonClasses } from "@/components/ui/Button";
import { FormError, FormSuccess, SelectField } from "@/components/ui/Field";
import { useLocale, useTranslations } from "@/i18n/client";
import { importStatementAction, previewStatementAction } from "@/lib/actions/statement-import";
import { formatDay } from "@/lib/format";
import type { ImportResult, PreviewStatus, StatementPreview } from "@/lib/services/statement-import";
import type { StatementMapping } from "@/lib/statement-import";

type StatementImportProps = {
  categories: Option[];
  members: Option[];
  currentUserId: string;
  currency: string;
  maxBytes: number;
};

export default function StatementImport({ categories, members, currentUserId, currency, maxBytes }: StatementImportProps) {
  const t = useTranslations("transactions");
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  // Each preview starts the review over (ImportReview keeps the choices).
  const [previewCount, setPreviewCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [reading, startReading] = useTransition();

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
      setPreviewCount(count => count + 1);
    });
  };

  if (result) return <ImportDone result={result} onAnother={() => setResult(null)} />;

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
          <ImportReview
            key={previewCount}
            rows={preview.rows}
            otherCategoryId={preview.otherCategoryId}
            categories={categories}
            members={members}
            currentUserId={currentUserId}
            currency={currency}
            importAction={importStatementAction}
            onImported={done => {
              setResult(done);
              setPreview(null);
              setFile(null);
            }}
          />
        </PreviewSection>
      ) : null}
    </div>
  );
}

/** What an import added, with the way on. */
export function ImportDone({ result, onAnother, anotherLabel }: { result: ImportResult; onAnother?: () => void; anotherLabel?: string }) {
  const t = useTranslations("transactions");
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
        {onAnother ? (
          <Button variant="secondary" size="sm" onClick={onAnother}>
            {anotherLabel ?? t("import.done.another")}
          </Button>
        ) : null}
      </div>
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
      <Button variant="secondary" size="sm" className="mt-3" pending={reading} data-needs-connection onClick={() => onApply(draft)}>
        {t("import.mapping.apply")}
      </Button>
    </details>
  );
}
