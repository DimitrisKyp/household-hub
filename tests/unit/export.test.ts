import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { exportFileName, isIsoDate, resolveExportPeriod, type ResolvedExportPeriod } from "@/lib/export-period";
import { buildExportWorkbook, currencyFormat, EXPORT_FORMAT } from "@/lib/export-workbook";
import type { ExportData } from "@/lib/services/export";

describe("resolveExportPeriod", () => {
  const today = "2026-03-15";
  const resolve = (input: Parameters<typeof resolveExportPeriod>[0]) => {
    const result = resolveExportPeriod(input, today);
    if (!result.ok) throw new Error(result.error);
    return result.value;
  };

  it("turns presets into half-open ranges", () => {
    expect(resolve({ period: "thisMonth" })).toMatchObject({ range: { from: "2026-03-01", to: "2026-04-01" }, last: "2026-03-31" });
    expect(resolve({ period: "lastMonth" }).range).toEqual({ from: "2026-02-01", to: "2026-03-01" });
    expect(resolve({ period: "thisYear" }).range).toEqual({ from: "2026-01-01", to: "2027-01-01" });
    expect(resolve({ period: "lastYear" })).toMatchObject({ range: { from: "2025-01-01", to: "2026-01-01" }, last: "2025-12-31" });
    expect(resolve({ period: "all" })).toMatchObject({ range: { from: null, to: null }, first: null, last: null });
  });

  it("crosses the year in January", () => {
    expect(resolveExportPeriod({ period: "lastMonth" }, "2026-01-10")).toMatchObject({
      ok: true,
      value: { range: { from: "2025-12-01", to: "2026-01-01" } },
    });
  });

  it("falls back to this month for an unknown period", () => {
    expect(resolve({ period: "everything" }).period).toBe("thisMonth");
    expect(resolve({}).period).toBe("thisMonth");
  });

  it("includes both days of a custom range, and allows an open side", () => {
    expect(resolve({ period: "custom", from: "2026-01-10", to: "2026-01-20" })).toMatchObject({
      range: { from: "2026-01-10", to: "2026-01-21" },
      first: "2026-01-10",
      last: "2026-01-20",
    });
    expect(resolve({ period: "custom", from: "2026-01-10", to: "" }).range).toEqual({ from: "2026-01-10", to: null });
    expect(resolve({ period: "custom", from: "", to: "2026-01-31" }).range).toEqual({ from: null, to: "2026-02-01" });
  });

  it("rejects impossible dates and a start after the end", () => {
    expect(resolveExportPeriod({ period: "custom", from: "2026-02-30" }, today)).toEqual({ ok: false, error: "errors.invalidDate" });
    expect(resolveExportPeriod({ period: "custom", to: "15/03/2026" }, today)).toEqual({ ok: false, error: "errors.invalidDate" });
    expect(resolveExportPeriod({ period: "custom", from: "2026-03-02", to: "2026-03-01" }, today)).toEqual({
      ok: false,
      error: "errors.fromAfterTo",
    });
  });

  it("checks real calendar days", () => {
    expect(isIsoDate("2024-02-29")).toBe(true);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2026-1-01")).toBe(false);
  });

  it("names the file after the days it covers", () => {
    expect(exportFileName({ first: "2026-03-01", last: "2026-03-31" }, today)).toBe("household-hub-2026-03-01_2026-03-31.xlsx");
    expect(exportFileName({ first: null, last: null }, today)).toBe("household-hub-start_2026-03-15.xlsx");
  });
});

describe("currencyFormat", () => {
  it("puts the symbol where the language does", () => {
    expect(currencyFormat("EUR", "en")).toBe('"€"#,##0.00;-"€"#,##0.00');
    expect(currencyFormat("EUR", "el")).toBe('#,##0.00 "€";-#,##0.00 "€"');
  });
});

const DATA: ExportData = {
  expenses: [
    {
      id: "e1",
      spentOn: "2026-03-02",
      title: "Groceries",
      categoryId: "c1",
      categoryName: "Food",
      amount: 42.5,
      paidByName: "Alex",
      notes: null,
    },
    {
      id: "e2",
      spentOn: "2026-03-05",
      title: "Cinema",
      categoryId: "c2",
      categoryName: "Fun",
      amount: 17.5,
      paidByName: null,
      notes: "Two tickets",
    },
  ],
  categories: [
    { id: "c1", name: "Food", monthlyLimit: 400, isArchived: false },
    { id: "c2", name: "Fun", monthlyLimit: null, isArchived: false },
    { id: "c3", name: "Old", monthlyLimit: 50, isArchived: true },
  ],
  recurring: [
    {
      id: "r1",
      type: "income",
      title: "Salary",
      categoryName: null,
      amount: 2000,
      frequency: "monthly",
      monthlyAmount: 2000,
      memberName: "Alex",
      startsOn: "2026-01-01",
      endsOn: null,
      isActive: true,
      nextDueOn: null,
      remindDaysBefore: 3,
    },
  ],
  tasks: [
    {
      id: "t1",
      title: "Renew insurance",
      kind: "vehicle",
      amount: 300,
      dueOn: "2026-03-20",
      repeat: "yearly",
      remindDaysBefore: 7,
      assigneeName: null,
      doneOn: null,
      doneByName: null,
    },
  ],
  goals: [{ id: "g1", name: "Holiday", status: "active", targetAmount: 1000, targetDate: null, saved: 250, ownerName: "Alex", note: null }],
  contributions: [{ id: "k1", goalId: "g1", goalName: "Holiday", contributedOn: "2026-03-03", amount: 100, userName: "Alex", note: null }],
  bankAccounts: [
    {
      id: "b1",
      bankName: "Alpha Bank",
      name: "Current",
      maskedIban: "GR16 •••• 0695",
      currency: "EUR",
      balance: 5000,
      balanceAt: new Date("2026-03-15T04:00:00Z"),
    },
    { id: "b2", bankName: "Revolut", name: "USD", maskedIban: null, currency: "USD", balance: 100, balanceAt: null },
  ],
};

const PERIOD: ResolvedExportPeriod = {
  period: "thisMonth",
  range: { from: "2026-03-01", to: "2026-04-01" },
  first: "2026-03-01",
  last: "2026-03-31",
};

/** Builds the file and opens it again, as Excel would. */
async function roundTrip(locale: string) {
  const workbook = buildExportWorkbook({
    data: DATA,
    period: PERIOD,
    household: { name: "The Smiths", currency: "EUR" },
    locale,
    generatedAt: new Date("2026-03-15T10:00:00Z"),
    today: "2026-03-15",
  });
  const opened = new ExcelJS.Workbook();
  await opened.xlsx.load(await workbook.xlsx.writeBuffer());
  return opened;
}

describe("buildExportWorkbook", () => {
  it("has one sheet per kind of data, after the summary, in the reader's language", async () => {
    const en = await roundTrip("en");
    expect(en.worksheets.map(sheet => sheet.name)).toEqual([
      "Summary",
      "Expenses",
      "Categories",
      "Recurring",
      "Reminders",
      "Goals",
      "Goal contributions",
      "Bank accounts",
      "meta",
    ]);
    const el = await roundTrip("el");
    expect(el.worksheets[1].name).toBe("Έξοδα");
    expect(el.getWorksheet("Έξοδα")?.getRow(1).getCell(2).value).toBe("Ημερομηνία");
  });

  it("writes expenses as real dates and amounts, with a hidden id column and a SUM total", async () => {
    const sheet = (await roundTrip("en")).getWorksheet("Expenses")!;
    expect(sheet.getRow(1).values).toEqual([undefined, "ID", "Date", "Title", "Category", "Amount", "Paid by", "Notes"]);
    expect(sheet.getColumn(1).hidden).toBe(true);
    expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });

    const first = sheet.getRow(2);
    expect(first.getCell(1).value).toBe("e1");
    expect(first.getCell(2).value).toEqual(new Date(Date.UTC(2026, 2, 2)));
    expect(first.getCell(2).numFmt).toBe("dd/mm/yyyy");
    expect(first.getCell(5).value).toBe(42.5);
    expect(first.getCell(5).numFmt).toBe('"€"#,##0.00;-"€"#,##0.00');

    const totals = sheet.getRow(4);
    expect(totals.getCell(2).value).toBe("Total");
    expect(totals.getCell(5).value).toEqual({ formula: "SUM(E2:E3)", result: 60 });
  });

  it("sums up the period on the summary sheet, with spending by category", async () => {
    const sheet = (await roundTrip("en")).getWorksheet("Summary")!;
    expect(sheet.getCell("A1").value).toBe("The Smiths: report");
    expect(sheet.getCell("B3").value).toBe("01/03/2026 – 31/03/2026");
    const value = (label: string) => {
      let found: unknown;
      sheet.eachRow(row => {
        if (row.getCell(1).value === label) found = row.getCell(2).value;
      });
      return found;
    };
    expect(value("Spent")).toBe(60);
    expect(value("Number of expenses")).toBe(2);
    expect(value("Recurring income per month")).toBe(2000);
    expect(value("Put towards goals")).toBe(100);
    // Only the accounts in the household's currency add up.
    expect(value("Bank balance")).toBe(5000);
    // Food (spent, with a budget), Fun (spent); the archived one without spending is left out.
    expect(value("Food")).toBe(400);
    expect(value("Old")).toBeUndefined();
  });

  it("translates the values people read, not only the headers", async () => {
    const workbook = await roundTrip("en");
    const reminders = workbook.getWorksheet("Reminders")!.getRow(2);
    expect(reminders.getCell(3).value).toBe("Vehicle");
    expect(reminders.getCell(6).value).toBe("Every year");
    expect(workbook.getWorksheet("Recurring")!.getRow(2).getCell(2).value).toBe("Income");
    expect(workbook.getWorksheet("Goals")!.getRow(2).getCell(7).value).toBe(0.25);
  });

  it("records the format in a hidden sheet, for a later import", async () => {
    const meta = (await roundTrip("el")).getWorksheet("meta")!;
    expect(meta.state).toBe("veryHidden");
    const values = Object.fromEntries(
      meta
        .getSheetValues()
        .filter(Boolean)
        .map(row => (row as unknown[]).slice(1, 3)),
    );
    expect(values).toMatchObject({
      format: EXPORT_FORMAT.name,
      version: EXPORT_FORMAT.version,
      locale: "el",
      currency: "EUR",
      from: "2026-03-01",
    });
  });
});
