// Reading a bank statement (the table a bank's e-banking exports) into transactions.
// Pure: a table of cells in, transactions out. Reading the file itself (CSV, Excel, the HTML tables
// some banks save as .xls) is in lib/statement-file.ts; the database side in services/statement-import.ts.
//
// Banks lay their exports out differently, so the columns are found from the header row (Greek or
// English words), and the person can correct them (StatementMapping). Amounts come as one signed
// column, a debit and a credit column, or an amount plus a "Χ/Π" (debit/credit) column.
import { createHash } from "node:crypto";

export type Cell = string | number | Date | boolean | null;

/** Which column holds what (0-based indexes into the header row). */
export type StatementMapping = {
  /** The header row's index in the table; the transactions are the rows after it. */
  headerRow: number;
  date: number;
  description: number;
  /** One amount column (signed, or with `sign`)... */
  amount: number | null;
  /** ...or separate columns for money out and money in. */
  debit: number | null;
  credit: number | null;
  /** A column saying whether `amount` is a debit or a credit ("Χ"/"Π", "D"/"C", "Χρέωση"/"Πίστωση"). */
  sign: number | null;
  /** With one amount column and no `sign`: what a positive amount is. Bank accounts show spending as
   *  negative ("in"); card statements often list purchases as positive ("out"). */
  positiveIs: "in" | "out";
};

export type StatementTransaction = {
  /** A fingerprint of this transaction (sha-256, hex): the same in every export that contains it. */
  key: string;
  date: string;
  /** The bank's description, on one line. */
  description: string;
  /** Always positive; `direction` says which way it went. */
  amount: number;
  direction: "out" | "in";
};

export type ParsedStatement = {
  /** The header row's labels, for correcting the mapping. */
  columns: string[];
  mapping: StatementMapping;
  transactions: StatementTransaction[];
  /** Rows after the header that aren't transactions (totals, balances, blank lines). */
  skipped: number;
};

export const MAX_STATEMENT_ROWS = 2000;

// ── Words in header rows ─────────────────────────────────────────────────────

/** Lowercase, without accents or extra spaces: "Ημ/νία Αξίας " → "ημ/νια αξιας". */
export const normalizeLabel = (value: Cell) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const WORDS = {
  date: ["ημερομηνια", "ημ/νια", "ημνια", "ημερ.", "date"],
  // The booking date is the day of the purchase; the value date can be days later.
  valueDate: ["αξια", "value", "valeur"],
  description: [
    "αιτιολογια",
    "περιγραφη",
    "description",
    "details",
    "narrative",
    "λεπτομερειες",
    "συναλλαγη",
    "αναλυση",
    "παρατηρησεις",
    "reference",
  ],
  amount: ["ποσο", "amount", "ποσον"],
  debit: ["χρεωση", "χρεωσεις", "debit", "αναληψη", "withdrawal", "εκροη"],
  credit: ["πιστωση", "πιστωσεις", "credit", "καταθεση", "deposit", "εισροη"],
  sign: ["προσημο", "χ/π", "π/χ", "d/c", "c/d", "dr/cr", "sign"],
  balance: ["υπολοιπο", "balance"],
};

const has = (label: string, words: string[]) => words.some(word => label.includes(word));

/** The mapping a header row suggests, or null if it doesn't look like one (no date or no amount). */
function mappingFromHeader(labels: string[], headerRow: number): Omit<StatementMapping, "positiveIs"> | null {
  const free = (index: number, taken: (number | null)[]) => !taken.includes(index);
  // Words in order of preference: "Αιτιολογία" wins over a "Τύπος συναλλαγής" column before it.
  const find = (words: string[], taken: (number | null)[], unless: string[] = []) => {
    for (const word of words) {
      const index = labels.findIndex((label, i) => free(i, taken) && label.includes(word) && !has(label, unless));
      if (index !== -1) return index;
    }
    return null;
  };

  // A booking date first; a value date only if it's the only one.
  const date = find(WORDS.date, [], WORDS.valueDate) ?? find(WORDS.date, []);
  if (date === null) return null;
  const sign = find(WORDS.sign, [date]);
  const debit = find(WORDS.debit, [date, sign], WORDS.balance);
  const credit = find(WORDS.credit, [date, sign, debit], WORDS.balance);
  const amount = find(WORDS.amount, [date, sign, debit, credit], WORDS.balance);
  const description = find(WORDS.description, [date, sign, debit, credit, amount], WORDS.balance);
  const split = debit !== null && credit !== null;
  if (!split && amount === null) return null;
  if (description === null) return null;
  return split
    ? { headerRow, date, description, amount: null, debit, credit, sign: null }
    : { headerRow, date, description, amount, debit: null, credit: null, sign };
}

/**
 * What a positive amount means, from the amounts themselves: with one amount column and no Χ/Π
 * column, any negative amount means negatives are spending ("in"); all positive means it's a list
 * of purchases, as card statements are ("out").
 */
export function positiveIsFor(table: Cell[][], mapping: Omit<StatementMapping, "positiveIs">): StatementMapping["positiveIs"] {
  const { amount, sign, headerRow } = mapping;
  if (amount === null || sign !== null) return "in";
  const amounts = table.slice(headerRow + 1).map(cells => parseAmount(cells[amount] ?? null));
  return amounts.every(value => value === null || value >= 0) ? "out" : "in";
}

/** Finds the header row among the first rows (banks put the account details above it). */
export function detectMapping(table: Cell[][]): StatementMapping | null {
  for (let row = 0; row < Math.min(table.length, 40); row++) {
    const found = mappingFromHeader(table[row].map(normalizeLabel), row);
    if (found) return { ...found, positiveIs: positiveIsFor(table, found) };
  }
  return null;
}

// ── Cells ────────────────────────────────────────────────────────────────────

const pad = (value: number) => String(value).padStart(2, "0");
const isoOf = (year: number, month: number, day: number) => {
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
};

/** A cell as "YYYY-MM-DD", or null. Day-first (dd/mm/yyyy), as Greek and most European banks write it. */
export function parseStatementDate(cell: Cell): string | null {
  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return null;
    // Spreadsheet dates arrive as midnight UTC on that day.
    return isoOf(cell.getUTCFullYear(), cell.getUTCMonth() + 1, cell.getUTCDate());
  }
  if (typeof cell === "number") {
    // An Excel serial date (days since 1899-12-30), between 1954 and 2119.
    if (cell < 20000 || cell > 80000) return null;
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(cell) * 86_400_000);
    return isoOf(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }
  if (typeof cell !== "string") return null;
  const text = cell.trim();
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T\s])/.exec(text);
  if (match) return isoOf(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})(?:$|\s)/.exec(text);
  if (!match) return null;
  const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
  return isoOf(year, Number(match[2]), Number(match[1]));
}

/**
 * A cell as a number, or null. Reads "1.234,56" (Greek/European), "1,234.56", "-12,50", "12,50-",
 * "(12.50)", "€ 12,50" and "12,50 EUR". With one separator: a comma is decimal; a dot is decimal
 * unless it's followed by exactly three digits ("1.234" is a thousand, as Greek banks write it).
 */
export function parseAmount(cell: Cell): number | null {
  if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;
  if (typeof cell !== "string") return null;
  let text = cell.replace(/[\s ]/g, "").replace(/€|eur|euro/gi, "");
  if (!text) return null;
  let negative = false;
  if (/^\(.*\)$/.test(text)) [negative, text] = [true, text.slice(1, -1)];
  if (text.endsWith("-")) [negative, text] = [true, text.slice(0, -1)];
  if (text.startsWith("-")) [negative, text] = [!negative, text.slice(1)];
  else if (text.startsWith("+")) text = text.slice(1);
  if (!/^[\d.,]+$/.test(text) || !/\d/.test(text)) return null;

  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  let normalized: string;
  if (lastComma !== -1 && lastDot !== -1) {
    // Both: the later one is the decimal separator.
    const decimal = lastComma > lastDot ? "," : ".";
    const thousands = decimal === "," ? "." : ",";
    normalized = text.split(thousands).join("").replace(decimal, ".");
  } else if (lastComma !== -1) {
    normalized = /^\d{1,3}(,\d{3})+$/.test(text) && text.split(",").length > 2 ? text.replace(/,/g, "") : text.replace(",", ".");
  } else if (lastDot !== -1) {
    normalized = /^\d{1,3}(\.\d{3})+$/.test(text) ? text.replace(/\./g, "") : text;
  } else {
    normalized = text;
  }
  if ((normalized.match(/\./g) ?? []).length > 1) return null;
  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

/** "Χ"/"D"/"Χρέωση" → out; "Π"/"C"/"Πίστωση" → in; anything else → null. Latin X and P count
 *  as Χ and Π (they look the same, and some exports use them). */
export function parseSign(cell: Cell): "out" | "in" | null {
  const label = normalizeLabel(cell).replace(/[.\s]/g, "");
  if (["χ", "x", "d", "dr", "debit", "χρεωση", "-"].includes(label)) return "out";
  if (["π", "p", "c", "cr", "credit", "πιστωση", "+"].includes(label)) return "in";
  return null;
}

/** The description on one line, without card numbers and long reference numbers. */
export function cleanDescription(value: Cell) {
  return String(value ?? "")
    .replace(/[xX*]{4,}\d{2,4}/g, " ")
    .replace(/\b\d{6,}\b/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–,.:;]+|[\s\-–,.:;]+$/g, "")
    .trim();
}

const cents = (value: number) => Math.round(value * 100);

// ── Rows ─────────────────────────────────────────────────────────────────────

function readRow(cells: Cell[], mapping: StatementMapping): Omit<StatementTransaction, "key"> | null {
  const date = parseStatementDate(cells[mapping.date] ?? null);
  if (!date) return null;
  const description = cleanDescription(cells[mapping.description] ?? null);

  let signed: number | null = null;
  if (mapping.debit !== null && mapping.credit !== null) {
    const debit = parseAmount(cells[mapping.debit] ?? null);
    const credit = parseAmount(cells[mapping.credit] ?? null);
    if (debit) signed = -Math.abs(debit);
    else if (credit) signed = Math.abs(credit);
  } else if (mapping.amount !== null) {
    const amount = parseAmount(cells[mapping.amount] ?? null);
    if (amount !== null && mapping.sign !== null) {
      const sign = parseSign(cells[mapping.sign] ?? null);
      signed = sign === "out" ? -Math.abs(amount) : sign === "in" ? Math.abs(amount) : amount;
    } else if (amount !== null) {
      signed = mapping.positiveIs === "out" ? -amount : amount;
    }
  }
  if (signed === null || cents(signed) === 0) return null;
  return { date, description, amount: Math.abs(cents(signed)) / 100, direction: signed < 0 ? "out" : "in" };
}

/**
 * The transactions in the table. Each one's key is a hash of its date, amount, direction and
 * description, plus how many identical ones came before it in this file (two €2.50 coffees on the
 * same day are two transactions), so another export covering the same days gives the same keys.
 */
export function readStatement(table: Cell[][], mapping: StatementMapping): ParsedStatement {
  const columns = (table[mapping.headerRow] ?? []).map(cell => String(cell ?? "").trim());
  const transactions: StatementTransaction[] = [];
  const seen = new Map<string, number>();
  let skipped = 0;
  for (const cells of table.slice(mapping.headerRow + 1)) {
    if (cells.every(cell => cell === null || String(cell).trim() === "")) continue;
    const row = readRow(cells, mapping);
    if (!row) {
      skipped++;
      continue;
    }
    if (transactions.length >= MAX_STATEMENT_ROWS) break;
    const identity = [row.date, cents(row.amount), row.direction, normalizeLabel(row.description)].join("|");
    const occurrence = seen.get(identity) ?? 0;
    seen.set(identity, occurrence + 1);
    const key = createHash("sha256").update(`${identity}|${occurrence}`).digest("hex");
    transactions.push({ key, ...row });
  }
  return { columns, mapping, transactions, skipped };
}
