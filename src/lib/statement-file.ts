// Reads an uploaded bank statement into a table of cells for lib/statement-import.ts.
// CSV (UTF-8 or the Greek Windows code page), Excel .xlsx, and the HTML tables some e-banking
// sites save with an .xls name. The old binary .xls format and PDFs aren't read.
import "server-only";
import ExcelJS from "exceljs";
import type { Cell } from "@/lib/statement-import";

/** Leaves room under Server Actions' 1 MB request limit (next.config.mts). */
export const MAX_STATEMENT_BYTES = 900_000;

export type StatementFileError = "tooBig" | "empty" | "unsupported" | "unreadable";

export class StatementFileProblem extends Error {
  constructor(readonly reason: StatementFileError) {
    super(reason);
  }
}

/** Text in UTF-8, or Windows-1253 (Greek) when it isn't valid UTF-8, as older exports are. */
function decodeText(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1253").decode(bytes);
  }
}

/** The delimiter used most on the first lines: ";" (Greek Excel), "," or a tab. */
function guessDelimiter(text: string) {
  const sample = text.split(/\r?\n/).slice(0, 20).join("\n");
  const counts = [";", ",", "\t"].map(delimiter => ({ delimiter, count: sample.split(delimiter).length }));
  return counts.sort((a, b) => b.count - a.count)[0].delimiter;
}

/** CSV with quoted fields ("a ""b"" c", line breaks inside quotes). */
export function parseCsv(text: string, delimiter = guessDelimiter(text)): Cell[][] {
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", euro: "€" };

/** The rows of the HTML tables in a page (what some banks save as "Excel"). */
export function parseHtmlTable(html: string): Cell[][] {
  const text = (value: string) =>
    value
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]*>/g, "")
      .replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (entity, name: string) => {
        if (name[0] === "#")
          return String.fromCodePoint(name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
        return ENTITIES[name.toLowerCase()] ?? entity;
      })
      .replace(/\s+/g, " ")
      .trim();
  return [...html.matchAll(/<tr[\s>][\s\S]*?<\/tr>/gi)].map(([row]) =>
    [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(([, cell]) => text(cell)),
  );
}

/** An ExcelJS cell value as a plain cell (formulas give their result, rich text its text). */
function excelCell(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return null;
  if (value instanceof Date || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if ("result" in value) return excelCell(value.result as ExcelJS.CellValue);
  if ("richText" in value) return value.richText.map(part => part.text).join("");
  if ("text" in value) return String(value.text);
  return null;
}

async function readWorkbook(bytes: Uint8Array): Promise<Cell[][]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  // The sheet with the most rows: some exports put a cover sheet first.
  const sheet = [...workbook.worksheets].sort((a, b) => b.actualRowCount - a.actualRowCount)[0];
  if (!sheet) return [];
  const rows: Cell[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, number) => {
    const values = row.values as ExcelJS.CellValue[];
    rows[number - 1] = values.slice(1).map(excelCell);
  });
  return Array.from(rows, row => row ?? []);
}

const startsWith = (bytes: Uint8Array, ...signature: number[]) => signature.every((byte, i) => bytes[i] === byte);

/** The table in an uploaded statement. Throws StatementFileProblem for files it can't read. */
export async function readStatementFile(file: File): Promise<Cell[][]> {
  if (file.size > MAX_STATEMENT_BYTES) throw new StatementFileProblem("tooBig");
  if (file.size === 0) throw new StatementFileProblem("empty");
  const bytes = new Uint8Array(await file.arrayBuffer());

  let table: Cell[][];
  try {
    if (startsWith(bytes, 0x50, 0x4b))
      table = await readWorkbook(bytes); // "PK": a zip, so .xlsx
    else if (startsWith(bytes, 0xd0, 0xcf, 0x11, 0xe0) || startsWith(bytes, 0x25, 0x50, 0x44, 0x46)) {
      throw new StatementFileProblem("unsupported"); // old binary .xls, or "%PDF"
    } else {
      const text = decodeText(bytes);
      table = /^\s*</.test(text) && /<table/i.test(text) ? parseHtmlTable(text) : parseCsv(text);
    }
  } catch (error) {
    if (error instanceof StatementFileProblem) throw error;
    throw new StatementFileProblem("unreadable");
  }
  if (!table.some(row => row.some(cell => cell !== null && String(cell).trim() !== ""))) throw new StatementFileProblem("empty");
  return table;
}
