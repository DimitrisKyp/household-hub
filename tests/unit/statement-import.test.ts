import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";
import {
  cleanDescription,
  detectMapping,
  parseAmount,
  parseSign,
  parseStatementDate,
  readStatement,
  type Cell,
  type StatementMapping,
} from "@/lib/statement-import";

vi.mock("server-only", () => ({}));
const { parseCsv, parseHtmlTable, readStatementFile, StatementFileProblem } = await import("@/lib/statement-file");

describe("parseAmount", () => {
  it.each([
    ["1.234,56", 1234.56],
    ["-12,50", -12.5],
    ["12,50-", -12.5],
    ["(12.50)", -12.5],
    ["1,234.56", 1234.56],
    ["€ 12,50", 12.5],
    ["12,50 EUR", 12.5],
    ["+3,00", 3],
    ["1.234", 1234],
    ["12.5", 12.5],
    ["1,234,567", 1234567],
    ["0,99", 0.99],
    [42.5, 42.5],
  ])("reads %j as %d", (cell, expected) => {
    expect(parseAmount(cell)).toBe(expected);
  });

  it.each(["", "abc", "1.2.3", null, "12/03/2026"])("rejects %j", cell => {
    expect(parseAmount(cell as Cell)).toBeNull();
  });
});

describe("parseStatementDate", () => {
  it("reads day-first dates, ISO dates, spreadsheet dates and serials", () => {
    expect(parseStatementDate("03/11/2026")).toBe("2026-11-03");
    expect(parseStatementDate("3.11.26")).toBe("2026-11-03");
    expect(parseStatementDate("03-11-2026 14:22")).toBe("2026-11-03");
    expect(parseStatementDate("2026-11-03")).toBe("2026-11-03");
    expect(parseStatementDate(new Date(Date.UTC(2026, 10, 3)))).toBe("2026-11-03");
    expect(parseStatementDate(46329)).toBe("2026-11-03");
  });

  it("rejects what isn't a date", () => {
    expect(parseStatementDate("31/02/2026")).toBeNull();
    expect(parseStatementDate("Σύνολο")).toBeNull();
    expect(parseStatementDate(12.5)).toBeNull();
    expect(parseStatementDate(null)).toBeNull();
  });
});

describe("parseSign and cleanDescription", () => {
  it("reads debit/credit markers in Greek and English", () => {
    expect(parseSign("Χ")).toBe("out");
    expect(parseSign("Χρέωση")).toBe("out");
    expect(parseSign("DR")).toBe("out");
    expect(parseSign("Π")).toBe("in");
    expect(parseSign("Πίστωση")).toBe("in");
    expect(parseSign("X")).toBe("out");
    expect(parseSign("P")).toBe("in");
    expect(parseSign("?")).toBeNull();
  });

  it("drops card and reference numbers", () => {
    expect(cleanDescription("ΑΓΟΡΑ ΚΑΡΤΑΣ  XXXX1234 LIDL HELLAS 123456789 ")).toBe("ΑΓΟΡΑ ΚΑΡΤΑΣ LIDL HELLAS");
    expect(cleanDescription("  - Netflix.com ")).toBe("Netflix.com");
  });
});

// A Greek bank account export: account details above the header, one signed amount column, a balance.
const SIGNED: Cell[][] = [
  ["Λογαριασμός", "GR12 0110 1230 0000 1234 5678 901"],
  ["Περίοδος", "01/11/2026 - 30/11/2026"],
  [],
  ["Ημερομηνία Συναλλαγής", "Ημερομηνία Αξίας", "Αιτιολογία", "Ποσό", "Υπόλοιπο"],
  ["03/11/2026", "04/11/2026", "ΑΓΟΡΑ ΚΑΡΤΑΣ XXXX1234 ΣΚΛΑΒΕΝΙΤΗΣ", "-42,50", "1.957,50"],
  ["05/11/2026", "05/11/2026", "ΜΙΣΘΟΔΟΣΙΑ", "1.500,00", "3.457,50"],
  ["07/11/2026", "07/11/2026", "ΚΑΦΕ", "-2,50", "3.455,00"],
  ["07/11/2026", "07/11/2026", "ΚΑΦΕ", "-2,50", "3.452,50"],
  ["", "", "Σύνολο", "1.452,50", ""],
];

describe("detectMapping and readStatement", () => {
  it("finds the header below the account details and prefers the booking date", () => {
    expect(detectMapping(SIGNED)).toEqual({
      headerRow: 3,
      date: 0,
      description: 2,
      amount: 3,
      debit: null,
      credit: null,
      sign: null,
      positiveIs: "in",
    });
  });

  it("reads signed amounts, skips totals and keys identical transactions apart", () => {
    const statement = readStatement(SIGNED, detectMapping(SIGNED)!);
    expect(statement.skipped).toBe(1);
    expect(statement.transactions.map(({ date, description, amount, direction }) => ({ date, description, amount, direction }))).toEqual([
      { date: "2026-11-03", description: "ΑΓΟΡΑ ΚΑΡΤΑΣ ΣΚΛΑΒΕΝΙΤΗΣ", amount: 42.5, direction: "out" },
      { date: "2026-11-05", description: "ΜΙΣΘΟΔΟΣΙΑ", amount: 1500, direction: "in" },
      { date: "2026-11-07", description: "ΚΑΦΕ", amount: 2.5, direction: "out" },
      { date: "2026-11-07", description: "ΚΑΦΕ", amount: 2.5, direction: "out" },
    ]);
    const keys = statement.transactions.map(item => item.key);
    expect(new Set(keys).size).toBe(4);
    expect(keys.every(key => /^[0-9a-f]{64}$/.test(key))).toBe(true);
  });

  it("gives the same keys for the same transactions in another export", () => {
    const overlapping: Cell[][] = [SIGNED[3], SIGNED[6], SIGNED[7], ["08/11/2026", "08/11/2026", "ΦΟΥΡΝΟΣ", "-3,20", "3.449,30"]];
    const first = readStatement(SIGNED, detectMapping(SIGNED)!)
      .transactions.slice(2)
      .map(item => item.key);
    const second = readStatement(overlapping, detectMapping(overlapping)!)
      .transactions.slice(0, 2)
      .map(item => item.key);
    expect(second).toEqual(first);
  });

  it("reads separate debit and credit columns", () => {
    const table: Cell[][] = [
      ["Ημ/νία", "Περιγραφή", "Χρέωση", "Πίστωση", "Υπόλοιπο"],
      ["01/12/2026", "ΔΕΗ", "85,10", "", "100,00"],
      ["02/12/2026", "ΕΠΙΣΤΡΟΦΗ", "", "10,00", "110,00"],
    ];
    const mapping = detectMapping(table)!;
    expect(mapping).toMatchObject({ date: 0, description: 1, amount: null, debit: 2, credit: 3 });
    expect(readStatement(table, mapping).transactions.map(item => [item.amount, item.direction])).toEqual([
      [85.1, "out"],
      [10, "in"],
    ]);
  });

  it("reads an amount with a Χ/Π column", () => {
    const table: Cell[][] = [
      ["Ημερομηνία", "Τύπος Συναλλαγής", "Αιτιολογία", "Ποσό", "Χ/Π"],
      ["01/12/2026", "ΑΓΟΡΑ", "VODAFONE", "30,00", "Χ"],
      ["02/12/2026", "ΜΕΤΑΦΟΡΑ", "ΑΠΟ ΤΑΜΙΕΥΤΗΡΙΟ", "50,00", "Π"],
    ];
    const mapping = detectMapping(table)!;
    expect(mapping).toMatchObject({ date: 0, description: 2, amount: 3, sign: 4 });
    expect(readStatement(table, mapping).transactions.map(item => [item.description, item.direction])).toEqual([
      ["VODAFONE", "out"],
      ["ΑΠΟ ΤΑΜΙΕΥΤΗΡΙΟ", "in"],
    ]);
  });

  it("reads Alpha Bank's unsigned amounts with a “Πρόσημο ποσού” column (Greek or Latin Χ/Π)", () => {
    const table: Cell[][] = [
      ["Ημερομηνία", "Αιτιολογία", "Ποσό", "Πρόσημο ποσού", "Υπόλοιπο"],
      ["01/12/2026", "ΣΚΛΑΒΕΝΙΤΗΣ", "42,50", "Χ", "957,50"],
      ["02/12/2026", "ΜΙΣΘΟΔΟΣΙΑ", "1.500,00", "Π", "2.457,50"],
      ["03/12/2026", "ΦΑΡΜΑΚΕΙΟ", "8,40", "X", "2.449,10"],
    ];
    const mapping = detectMapping(table)!;
    expect(mapping).toMatchObject({ date: 0, description: 1, amount: 2, sign: 3 });
    expect(readStatement(table, mapping).transactions.map(item => [item.description, item.amount, item.direction])).toEqual([
      ["ΣΚΛΑΒΕΝΙΤΗΣ", 42.5, "out"],
      ["ΜΙΣΘΟΔΟΣΙΑ", 1500, "in"],
      ["ΦΑΡΜΑΚΕΙΟ", 8.4, "out"],
    ]);
  });

  it("treats positive amounts as spending when there are no negatives (card statements)", () => {
    const table: Cell[][] = [
      ["Date", "Description", "Amount"],
      ["2026-12-01", "Amazon", "19.99"],
    ];
    const mapping = detectMapping(table)!;
    expect(mapping.positiveIs).toBe("out");
    expect(readStatement(table, mapping).transactions[0]).toMatchObject({ amount: 19.99, direction: "out" });
  });

  it("returns null without a date or amount column", () => {
    expect(
      detectMapping([
        ["Name", "Notes"],
        ["a", "b"],
      ]),
    ).toBeNull();
  });

  it("uses a corrected mapping", () => {
    const table: Cell[][] = [
      ["When", "What", "How much"],
      ["01/12/2026", "Bakery", "-4,00"],
    ];
    const mapping: StatementMapping = {
      headerRow: 0,
      date: 0,
      description: 1,
      amount: 2,
      debit: null,
      credit: null,
      sign: null,
      positiveIs: "in",
    };
    expect(readStatement(table, mapping).transactions[0]).toMatchObject({ description: "Bakery", amount: 4, direction: "out" });
  });
});

describe("statement files", () => {
  it("parses CSV with ; and quoted fields", () => {
    expect(parseCsv('Ημερομηνία;Αιτιολογία;Ποσό\r\n01/12/2026;"ΑΓΟΡΑ ""Α"" ; Β";-1,50\r\n')).toEqual([
      ["Ημερομηνία", "Αιτιολογία", "Ποσό"],
      ["01/12/2026", 'ΑΓΟΡΑ "Α" ; Β', "-1,50"],
    ]);
  });

  it("parses the HTML tables saved as .xls", () => {
    expect(
      parseHtmlTable("<table><tr><th>Ημερομηνία</th><th>Ποσό</th></tr><tr><td>01/12/2026</td><td>-1,50&nbsp;&euro;</td></tr></table>"),
    ).toEqual([
      ["Ημερομηνία", "Ποσό"],
      ["01/12/2026", "-1,50 €"],
    ]);
  });

  it("reads a Greek-code-page CSV", async () => {
    const bytes = new Uint8Array([0xc7, 0xec, 0xe5, 0xf1, 0xef, 0xec, 0xe7, 0xed, 0xdf, 0xe1, 0x3b, 0xd0, 0xef, 0xf3, 0xfc, 0x0a]);
    const table = await readStatementFile(new File([bytes], "statement.csv"));
    expect(table[0]).toEqual(["Ημερομηνία", "Ποσό"]);
  });

  it("reads an .xlsx, from the sheet with the most rows", async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("Cover").addRow(["Statement"]);
    const sheet = workbook.addWorksheet("Movements");
    sheet.addRow(["Ημερομηνία", "Αιτιολογία", "Ποσό"]);
    sheet.addRow([new Date(Date.UTC(2026, 11, 1)), "ΦΑΡΜΑΚΕΙΟ", -12.4]);
    const buffer = await workbook.xlsx.writeBuffer();
    const table = await readStatementFile(new File([buffer], "statement.xlsx"));
    const statement = readStatement(table, detectMapping(table)!);
    expect(statement.transactions[0]).toMatchObject({ date: "2026-12-01", description: "ΦΑΡΜΑΚΕΙΟ", amount: 12.4, direction: "out" });
  });

  it("refuses PDFs, old .xls and empty files", async () => {
    const problem = (bytes: number[]) => readStatementFile(new File([new Uint8Array(bytes)], "x")).catch((error: unknown) => error);
    expect(await problem([0x25, 0x50, 0x44, 0x46, 0x2d])).toMatchObject({ reason: "unsupported" });
    expect(await problem([0xd0, 0xcf, 0x11, 0xe0, 0x00])).toMatchObject({ reason: "unsupported" });
    expect(await problem([0x0a, 0x20])).toBeInstanceOf(StatementFileProblem);
  });
});
