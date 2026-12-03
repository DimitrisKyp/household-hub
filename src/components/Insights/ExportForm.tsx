"use client";
// The "Download a report" form on the Insights page. A plain GET form to /api/export: the browser
// downloads the file by itself and stays on the page, and it works before JavaScript loads.
// JavaScript only shows the two date fields when "Custom range" is picked.
import { useState } from "react";
import { buttonClasses } from "@/components/ui/Button";
import TextField, { FormError, SelectField } from "@/components/ui/Field";
import { useTranslations } from "@/i18n/client";
import { EXPORT_PERIODS, type ExportPeriod } from "@/lib/export-period";

type Props = {
  /** What was chosen before an error sent the person back here. */
  initial: { period: ExportPeriod; from: string; to: string };
  /** The Insights range shown now, so coming back after an error keeps it. */
  range: string | null;
  error: string | null;
  today: string;
};

export default function ExportForm({ initial, range, error, today }: Props) {
  const t = useTranslations("export");
  const [period, setPeriod] = useState<ExportPeriod>(initial.period);
  const [from, setFrom] = useState(initial.from);

  return (
    <form action="/api/export" method="get" className="flex flex-col gap-3">
      {range ? <input type="hidden" name="range" value={range} /> : null}
      <FormError message={error} />
      <div className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_1fr]">
        <SelectField id="period" label={t("form.period")} value={period} onChange={event => setPeriod(event.target.value as ExportPeriod)}>
          {EXPORT_PERIODS.map(key => (
            <option key={key} value={key}>
              {t(`form.periods.${key}`)}
            </option>
          ))}
        </SelectField>
        {period === "custom" ? (
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="sr-only">{t("form.periods.custom")}</legend>
            <TextField
              id="from"
              type="date"
              label={t("form.from")}
              max={today}
              value={from}
              onChange={event => setFrom(event.target.value)}
              hint={t("form.rangeHint")}
            />
            <TextField id="to" type="date" label={t("form.to")} min={from || undefined} defaultValue={initial.to} />
          </fieldset>
        ) : null}
      </div>
      <p className="text-xs leading-5 text-slate-400">{t("form.periodNote")}</p>
      <button type="submit" className={buttonClasses({ className: "w-fit" })}>
        {t("form.download")}
      </button>
    </form>
  );
}
