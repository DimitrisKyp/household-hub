// Builds the Excel report (an ExcelJS Workbook) from the rows loaded by services/export.ts.
// No database or request access: data and language in, workbook out, so tests can open the file.
//
// Layout, the same on every data sheet: one header row (bold, frozen, with filters), one row per
// record, a totals row with SUM formulas where adding up makes sense. Amounts are numbers with a
// currency format and dates are real Excel dates, so sorting, filtering and formulas work, and
// Excel shows them in the reader's own regional format.
//
// Ready for a later import: column A of every data sheet holds the row's id (hidden), and a hidden
// "meta" sheet records the format version, language, currency and period of the file.
import ExcelJS from "exceljs";
import { DEFAULT_LOCALE, isLocale, numberLocale, type Locale } from "@/i18n/config";
import { MESSAGES } from "@/i18n/messages";
import { createTranslator } from "@/i18n/translate";
import type { ExportData } from "@/lib/services/export";
import type { ResolvedExportPeriod } from "@/lib/export-period";

/** Changes when the layout changes in a way an import would need to know about. */
export const EXPORT_FORMAT = { name: "household-hub-export", version: 1 } as const;

type CellValue = string | number | Date | null | undefined;
type Format = "text" | "money" | "date" | "int" | "percent";

type Column<Row> = {
  header: string;
  width: number;
  format?: Format;
  value: (row: Row) => CellValue;
  /** Add a SUM of this column under the last row. */
  total?: boolean;
};

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE0F2F1" } };
const DATE_FORMAT = "dd/mm/yyyy";
const cents = (value: number) => Math.round(value * 100) / 100;

/** "YYYY-MM-DD" → an Excel date (midnight UTC, which ExcelJS turns into that day exactly). */
const excelDate = (isoDate: string | null | undefined) => {
  if (!isoDate) return null;
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};

/**
 * An Excel number format for the currency, with the symbol where the language puts it:
 * "€"#,##0.00 in English, #,##0.00 "€" in Greek. Excel replaces , and . with the reader's own separators.
 */
export function currencyFormat(currency: string, locale: string) {
  const parts = new Intl.NumberFormat(numberLocale(locale), { style: "currency", currency }).formatToParts(1);
  const symbol = parts.find(part => part.type === "currency")?.value ?? currency;
  const symbolFirst = parts.findIndex(part => part.type === "currency") < parts.findIndex(part => part.type === "integer");
  const quoted = `"${symbol.replaceAll('"', "")}"`;
  const positive = symbolFirst ? `${quoted}#,##0.00` : `#,##0.00 ${quoted}`;
  return `${positive};-${positive}`;
}

/** Excel's column letter for a 1-based index (1 → A, 27 → AA). */
const columnLetter = (index: number): string =>
  index <= 0 ? "" : columnLetter(Math.floor((index - 1) / 26)) + String.fromCharCode(65 + ((index - 1) % 26));

/** Translators for the labels the file uses, in one language. */
function labels(locale: Locale) {
  const messages = MESSAGES[locale];
  return {
    t: createTranslator(locale, messages, "export"),
    budget: createTranslator(locale, messages, "budget"),
    reminders: createTranslator(locale, messages, "reminders"),
  };
}

export type BuildExportInput = {
  data: ExportData;
  period: ResolvedExportPeriod;
  household: { name: string; currency: string };
  locale: string;
  generatedAt: Date;
  /** Today in the household's timezone ("YYYY-MM-DD"), shown as the day the file was made. */
  today: string;
};

export function buildExportWorkbook({ data, period, household, locale: requestedLocale, generatedAt, today }: BuildExportInput) {
  const locale = isLocale(requestedLocale) ? requestedLocale : DEFAULT_LOCALE;
  const { t, budget, reminders } = labels(locale);
  const moneyFormat = currencyFormat(household.currency, locale);
  const yesNo = (value: boolean) => t(value ? "values.yes" : "values.no");

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Household Hub";
  workbook.created = generatedAt;

  const formatCell = (cell: { numFmt?: string }, format: Format | undefined) => {
    if (format === "money") cell.numFmt = moneyFormat;
    else if (format === "date") cell.numFmt = DATE_FORMAT;
    else if (format === "percent") cell.numFmt = "0%";
    else if (format === "int") cell.numFmt = "0";
  };

  /** A sheet with the hidden id column, then `columns`, then a totals row if any column asks for one. */
  function addTable<Row extends { id: string }>(name: string, columns: Column<Row>[], rows: Row[]) {
    const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    const all: Column<Row>[] = [{ header: t("columns.id"), width: 38, value: row => row.id }, ...columns];
    sheet.columns = all.map(column => ({ header: column.header, width: column.width }));
    sheet.getColumn(1).hidden = true;

    const header = sheet.getRow(1);
    header.font = { bold: true };
    header.fill = HEADER_FILL;

    for (const row of rows) {
      const added = sheet.addRow(all.map(column => column.value(row) ?? null));
      all.forEach((column, index) => formatCell(added.getCell(index + 1), column.format));
    }
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: all.length } };

    if (all.some(column => column.total)) {
      const lastDataRow = rows.length + 1;
      const totals = sheet.addRow([]);
      totals.font = { bold: true };
      // In the first visible column (B): the id column is hidden.
      totals.getCell(2).value = t("summary.total");
      all.forEach((column, index) => {
        if (!column.total) return;
        const letter = columnLetter(index + 1);
        const result = cents(rows.reduce((sum, row) => sum + (Number(column.value(row)) || 0), 0));
        // The cached result shows in viewers that don't recalculate; Excel recalculates it on edit.
        const cell = totals.getCell(index + 1);
        cell.value = { formula: `SUM(${letter}2:${letter}${lastDataRow})`, result };
        formatCell(cell, column.format);
      });
    }
    return sheet;
  }

  // ── Summary ────────────────────────────────────────────────────────────────
  const spent = cents(data.expenses.reduce((sum, row) => sum + row.amount, 0));
  const contributed = cents(data.contributions.reduce((sum, row) => sum + row.amount, 0));
  const active = data.recurring.filter(row => row.isActive);
  const monthlyOf = (type: "income" | "expense") =>
    cents(active.filter(row => row.type === type).reduce((sum, row) => sum + row.monthlyAmount, 0));
  // Accounts in another currency can't be added to the household's; they're on their own sheet.
  const bankBalance = cents(
    data.bankAccounts.filter(row => row.currency === household.currency).reduce((sum, row) => sum + (row.balance ?? 0), 0),
  );

  const summary = workbook.addWorksheet(t("sheets.summary"));
  summary.columns = [{ width: 38 }, { width: 22 }, { width: 18 }, { width: 12 }];
  summary.getCell("A1").value = t("summary.title", { household: household.name });
  summary.getCell("A1").font = { bold: true, size: 16 };

  // dd/mm/yyyy, like the date cells.
  const day = (iso: string) => iso.split("-").reverse().join("/");
  const periodText = (() => {
    const { first, last } = period;
    if (first && last) return t("summary.range", { from: day(first), to: day(last) });
    if (first) return t("summary.fromOnly", { date: day(first) });
    if (last) return t("summary.untilOnly", { date: day(last) });
    return t("summary.allTime");
  })();

  const facts: [string, CellValue, Format?][] = [
    [t("summary.period"), periodText],
    [t("summary.created"), day(today)],
    [t("summary.currency"), household.currency],
  ];
  const totals: [string, CellValue, Format?][] = [
    [t("summary.spent"), spent, "money"],
    [t("summary.expenseCount"), data.expenses.length, "int"],
    [t("summary.monthlyIncome"), monthlyOf("income"), "money"],
    [t("summary.monthlyBills"), monthlyOf("expense"), "money"],
    [t("summary.contributed"), contributed, "money"],
    [t("summary.bankBalance"), bankBalance, "money"],
  ];
  const addPairs = (startRow: number, pairs: [string, CellValue, Format?][]) =>
    pairs.forEach(([label, value, format], index) => {
      const row = summary.getRow(startRow + index);
      row.getCell(1).value = label;
      row.getCell(2).value = value ?? null;
      formatCell(row.getCell(2), format);
    });
  addPairs(3, facts);
  summary.getCell("A7").value = t("summary.totals");
  summary.getCell("A7").font = { bold: true, size: 13 };
  addPairs(8, totals);

  // Spending per category in the period, largest first, next to each category's monthly budget.
  // Lists categories with spending, and current ones with a budget (spent nothing is news too).
  const byCategory = new Map<string, number>();
  for (const row of data.expenses) byCategory.set(row.categoryId, (byCategory.get(row.categoryId) ?? 0) + row.amount);
  const categoryRows = data.categories
    .map(row => ({ name: row.name, budget: row.monthlyLimit, isArchived: row.isArchived, spent: cents(byCategory.get(row.id) ?? 0) }))
    .filter(row => row.spent > 0 || (row.budget !== null && !row.isArchived))
    .sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name, locale));

  const tableStart = 8 + totals.length + 1;
  summary.getCell(`A${tableStart}`).value = t("summary.byCategory");
  summary.getCell(`A${tableStart}`).font = { bold: true, size: 13 };
  const headerRow = summary.getRow(tableStart + 1);
  [t("columns.category"), t("columns.monthlyBudget"), t("columns.spent"), t("columns.share")].forEach((label, index) => {
    headerRow.getCell(index + 1).value = label;
  });
  headerRow.font = { bold: true };
  headerRow.eachCell(cell => {
    cell.fill = HEADER_FILL;
  });
  categoryRows.forEach((row, index) => {
    const excelRow = summary.getRow(tableStart + 2 + index);
    excelRow.getCell(1).value = row.name;
    excelRow.getCell(2).value = row.budget;
    excelRow.getCell(3).value = row.spent;
    excelRow.getCell(4).value = spent ? row.spent / spent : 0;
    formatCell(excelRow.getCell(2), "money");
    formatCell(excelRow.getCell(3), "money");
    formatCell(excelRow.getCell(4), "percent");
  });

  // ── Data sheets ────────────────────────────────────────────────────────────
  addTable(
    t("sheets.expenses"),
    [
      { header: t("columns.date"), width: 12, format: "date", value: row => excelDate(row.spentOn) },
      { header: t("columns.title"), width: 32, value: row => row.title },
      { header: t("columns.category"), width: 20, value: row => row.categoryName },
      { header: t("columns.amount"), width: 14, format: "money", value: row => row.amount, total: true },
      { header: t("columns.paidBy"), width: 18, value: row => row.paidByName },
      { header: t("columns.notes"), width: 40, value: row => row.notes },
    ],
    data.expenses,
  );

  addTable(
    t("sheets.categories"),
    [
      { header: t("columns.name"), width: 24, value: row => row.name },
      { header: t("columns.monthlyBudget"), width: 18, format: "money", value: row => row.monthlyLimit },
      { header: t("columns.archived"), width: 12, value: row => yesNo(row.isArchived) },
    ],
    data.categories,
  );

  addTable(
    t("sheets.recurring"),
    [
      { header: t("columns.type"), width: 12, value: row => t(row.type === "income" ? "values.income" : "values.bill") },
      { header: t("columns.title"), width: 28, value: row => row.title },
      { header: t("columns.category"), width: 20, value: row => row.categoryName },
      { header: t("columns.amount"), width: 14, format: "money", value: row => row.amount },
      { header: t("columns.frequency"), width: 12, value: row => budget(`frequencies.${row.frequency}`) },
      { header: t("columns.perMonth"), width: 14, format: "money", value: row => row.monthlyAmount },
      { header: t("columns.member"), width: 18, value: row => row.memberName },
      { header: t("columns.starts"), width: 12, format: "date", value: row => excelDate(row.startsOn) },
      { header: t("columns.ends"), width: 12, format: "date", value: row => excelDate(row.endsOn) },
      { header: t("columns.active"), width: 10, value: row => yesNo(row.isActive) },
      { header: t("columns.nextDue"), width: 12, format: "date", value: row => excelDate(row.nextDueOn) },
      { header: t("columns.remindDays"), width: 12, format: "int", value: row => (row.nextDueOn ? row.remindDaysBefore : null) },
    ],
    data.recurring,
  );

  addTable(
    t("sheets.reminders"),
    [
      { header: t("columns.title"), width: 30, value: row => row.title },
      { header: t("columns.kind"), width: 16, value: row => reminders(`kinds.${row.kind}`) },
      { header: t("columns.amount"), width: 14, format: "money", value: row => row.amount, total: true },
      { header: t("columns.due"), width: 12, format: "date", value: row => excelDate(row.dueOn) },
      { header: t("columns.repeats"), width: 16, value: row => reminders(`repeats.${row.repeat ?? "none"}`) },
      { header: t("columns.remindDays"), width: 12, format: "int", value: row => row.remindDaysBefore },
      { header: t("columns.assignee"), width: 18, value: row => row.assigneeName },
      { header: t("columns.doneOn"), width: 12, format: "date", value: row => excelDate(row.doneOn) },
      { header: t("columns.doneBy"), width: 18, value: row => row.doneByName },
    ],
    data.tasks,
  );

  const savedInPeriod = new Map<string, number>();
  for (const row of data.contributions) savedInPeriod.set(row.goalId, (savedInPeriod.get(row.goalId) ?? 0) + row.amount);
  addTable(
    t("sheets.goals"),
    [
      { header: t("columns.name"), width: 26, value: row => row.name },
      { header: t("columns.status"), width: 12, value: row => t(`values.goalStatus.${row.status}`) },
      { header: t("columns.target"), width: 14, format: "money", value: row => row.targetAmount, total: true },
      { header: t("columns.targetDate"), width: 12, format: "date", value: row => excelDate(row.targetDate) },
      { header: t("columns.saved"), width: 14, format: "money", value: row => row.saved, total: true },
      { header: t("columns.progress"), width: 10, format: "percent", value: row => Math.max(0, Math.min(row.saved / row.targetAmount, 1)) },
      { header: t("columns.savedInPeriod"), width: 14, format: "money", value: row => cents(savedInPeriod.get(row.id) ?? 0), total: true },
      { header: t("columns.owner"), width: 18, value: row => row.ownerName },
      { header: t("columns.note"), width: 40, value: row => row.note },
    ],
    data.goals,
  );

  addTable(
    t("sheets.contributions"),
    [
      { header: t("columns.date"), width: 12, format: "date", value: row => excelDate(row.contributedOn) },
      { header: t("columns.goal"), width: 26, value: row => row.goalName },
      { header: t("columns.amount"), width: 14, format: "money", value: row => row.amount, total: true },
      { header: t("columns.by"), width: 18, value: row => row.userName },
      { header: t("columns.note"), width: 40, value: row => row.note },
    ],
    data.contributions,
  );

  addTable(
    t("sheets.bankAccounts"),
    [
      { header: t("columns.bank"), width: 22, value: row => row.bankName },
      { header: t("columns.account"), width: 28, value: row => row.name },
      { header: t("columns.iban"), width: 18, value: row => row.maskedIban },
      { header: t("columns.currency"), width: 10, value: row => row.currency },
      { header: t("columns.balance"), width: 16, format: "money", value: row => row.balance },
      { header: t("columns.updated"), width: 12, format: "date", value: row => excelDate(row.balanceAt?.toISOString().slice(0, 10)) },
    ],
    data.bankAccounts,
  );

  // ── Meta (hidden): what a later import needs to read the file back ───────────
  const meta = workbook.addWorksheet("meta", { state: "veryHidden" });
  meta.addRows([
    ["format", EXPORT_FORMAT.name],
    ["version", EXPORT_FORMAT.version],
    ["locale", locale],
    ["currency", household.currency],
    ["from", period.first ?? ""],
    ["to", period.last ?? ""],
    ["generatedAt", generatedAt.toISOString()],
  ]);

  return workbook;
}
