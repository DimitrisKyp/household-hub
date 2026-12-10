// Importing a bank statement as expenses, in two steps: preview (read the file, mark what's already
// in the app, suggest categories) and import (the rows the person kept, with their categories).
// Only money going out becomes an expense: the app tracks spending; income is on the Finances page.
import "server-only";
import { and, eq, gte, inArray, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { db } from "@/db";
import { getTranslations } from "@/i18n/server";
import { category, expense } from "@/db/schema";
import { NO_EXPENSE_TITLE, todayIn } from "@/lib/format";
import { UUID_PATTERN } from "@/lib/forms";
import { announce, liveMessage } from "@/lib/live";
import { authorize, can } from "@/lib/policy";
import { readStatementFile, StatementFileProblem } from "@/lib/statement-file";
import {
  cleanDescription,
  detectMapping,
  MAX_STATEMENT_ROWS,
  normalizeLabel,
  parseStatementDate,
  positiveIsFor,
  readStatement,
  type StatementMapping,
  type StatementTransaction,
} from "@/lib/statement-import";
import { badRequest, conflict, ok, type ServiceContext, type ServiceResult } from "@/lib/services/core";
import { MAX_EXPENSE_TITLE_LENGTH } from "@/lib/services/expenses";
import { findMemberRole } from "@/lib/services/members";
import { checkBudgetAlert } from "@/lib/services/notifications";

export type PreviewStatus =
  /** Not in the app yet. */
  | "new"
  /** Imported before (from this or another statement covering the same days). */
  | "imported"
  /** Same day and amount as an expense someone added by hand: probably the same purchase. */
  | "possibleDuplicate"
  /** In a month closed for changes (lib/policy.ts): it can't be added. */
  | "closed";

export type PreviewRow = Omit<StatementTransaction, "direction"> & {
  /** The expense's description: the bank's, without card and reference numbers, at most 120 characters. */
  title: string;
  status: PreviewStatus;
  /** For "possibleDuplicate": the description of the expense it matches. */
  match: string | null;
  /** The category used most for expenses with this description, else the "Other" one (otherCategoryId). */
  categoryId: string;
};

export type StatementPreview = {
  columns: string[];
  mapping: StatementMapping;
  /** Money going out, oldest first. */
  rows: PreviewRow[];
  /** Money coming in: counted, not imported. */
  moneyIn: number;
  /** Lines that weren't transactions (totals, balances). */
  skipped: number;
  /** Where rows without a suggestion go: the household's "Other" category, or NEW_OTHER_CATEGORY
   *  when it has none yet (it's created on import, only if a row is still in it). */
  otherCategoryId: string;
};

/** Stands for an "Other" category that doesn't exist yet. */
export const NEW_OTHER_CATEGORY = "new:other";
/** Names taken as the household's "Other" category, compared without case or accents. */
const OTHER_NAMES = ["other", "others", "αλλα", "λοιπα", "διαφορα"];

/** The household's "Other" category (an active one first), or undefined. */
async function findOtherCategory(executor: Pick<typeof db, "select">, householdId: string) {
  const rows = await executor
    .select({ id: category.id, isArchived: category.isArchived, name: category.name })
    .from(category)
    .where(eq(category.householdId, householdId));
  const others = rows.filter(row => OTHER_NAMES.includes(normalizeLabel(row.name)));
  return others.find(row => !row.isArchived) ?? others[0];
}

const titleOf = (description: string) => description.slice(0, MAX_EXPENSE_TITLE_LENGTH).trim();
const cents = (value: number) => Math.round(value * 100);

/** A mapping sent back by the browser, checked against the file's columns. */
const mappingSchema = (columnCount: number, rowCount: number) => {
  const column = z
    .number()
    .int()
    .min(0)
    .max(Math.max(0, columnCount - 1));
  return z.object({
    headerRow: z
      .number()
      .int()
      .min(0)
      .max(Math.max(0, rowCount - 1)),
    date: column,
    description: column,
    amount: column.nullable(),
    debit: column.nullable(),
    credit: column.nullable(),
    sign: column.nullable(),
    positiveIs: z.enum(["in", "out"]),
  });
};

/**
 * Reads a statement and says what importing it would do. `mapping` corrects the columns the
 * header row suggested (null = use those).
 */
export async function previewStatement(
  ctx: ServiceContext,
  file: File,
  requested: StatementMapping | null,
): Promise<ServiceResult<StatementPreview>> {
  authorize(ctx.subject, "expense.create");
  let table;
  try {
    table = await readStatementFile(file);
  } catch (error) {
    if (error instanceof StatementFileProblem) return conflict(`import.errors.${error.reason}`);
    throw error;
  }

  const detected = detectMapping(table);
  let mapping = detected;
  if (requested) {
    const columnCount = Math.max(...table.map(row => row.length));
    const parsed = mappingSchema(columnCount, table.length).safeParse(requested);
    if (!parsed.success) return badRequest("import.errors.badMapping");
    // The page doesn't ask what a positive amount means: it follows from the amounts, as when detected.
    mapping = { ...parsed.data, positiveIs: positiveIsFor(table, parsed.data) };
  }
  if (!mapping) return conflict("import.errors.noColumns");

  const statement = readStatement(table, mapping);
  const out = statement.transactions.filter(item => item.direction === "out");
  const base = { columns: statement.columns, mapping, moneyIn: statement.transactions.length - out.length, skipped: statement.skipped };
  return ok({ ...base, ...(await reviewRows(ctx, out)) });
}

/** Money going out, from a statement or a connected bank (lib/services/bank.ts), ready for review. */
export type ReviewItem = Pick<StatementTransaction, "key" | "date" | "description" | "amount">;

/**
 * What importing `items` would do: each one's status (new, imported before, a possible duplicate of
 * an expense typed in by hand, in a closed month) and suggested category, oldest first.
 * `matchImported`: also take expenses imported from somewhere else (a statement, when the items come
 * from a bank) as possible duplicates, since their keys differ.
 */
export async function reviewRows(
  ctx: ServiceContext,
  items: ReviewItem[],
  { matchImported = false } = {},
): Promise<{ rows: PreviewRow[]; otherCategoryId: string }> {
  const out = [...items].sort((a, b) => a.date.localeCompare(b.date));
  const other = await findOtherCategory(db, ctx.householdId);
  const otherCategoryId = other && !other.isArchived ? other.id : NEW_OTHER_CATEGORY;
  if (!out.length) return { otherCategoryId, rows: [] };

  const from = out[0].date;
  const to = out[out.length - 1].date;
  const keys = out.map(item => item.key);
  const [imported, typedIn, usual] = await Promise.all([
    db
      .select({ key: expense.importKey })
      .from(expense)
      .where(and(eq(expense.householdId, ctx.householdId), inArray(expense.importKey, keys))),
    db
      .select({ spentOn: expense.spentOn, amount: expense.amount, title: expense.title })
      .from(expense)
      .where(
        and(
          eq(expense.householdId, ctx.householdId),
          matchImported ? or(isNull(expense.importKey), notInArray(expense.importKey, keys)) : isNull(expense.importKey),
          gte(expense.spentOn, from),
          lte(expense.spentOn, to),
        ),
      ),
    // Every description the household has used, per category; compared below without case or
    // accents (PostgreSQL's lower() keeps accents, so it can't do this in SQL).
    db
      .select({ title: expense.title, categoryId: expense.categoryId, count: sql`count(*)`.mapWith(Number) })
      .from(expense)
      .innerJoin(category, eq(category.id, expense.categoryId))
      .where(and(eq(expense.householdId, ctx.householdId), eq(category.isArchived, false)))
      .groupBy(expense.title, expense.categoryId),
  ]);

  const importedKeys = new Set(imported.map(row => row.key));
  // Each expense typed in by hand matches one row at most.
  const typedInBySlot = new Map<string, string[]>();
  for (const row of typedIn) {
    const slot = `${row.spentOn}|${cents(row.amount)}`;
    typedInBySlot.set(slot, [...(typedInBySlot.get(slot) ?? []), row.title]);
  }
  const suggestion = new Map<string, { categoryId: string; count: number }>();
  for (const row of usual) {
    const title = normalizeLabel(row.title);
    const best = suggestion.get(title);
    // Titles differing only in case or accents add up.
    if (best?.categoryId === row.categoryId) best.count += row.count;
    else if ((best?.count ?? 0) < row.count) suggestion.set(title, { categoryId: row.categoryId, count: row.count });
  }

  const rows = out.map(({ key, date, description, amount }): PreviewRow => {
    const item = { key, date, description, amount };
    const title = titleOf(item.description);
    const categoryId = suggestion.get(normalizeLabel(title))?.categoryId ?? otherCategoryId;
    if (importedKeys.has(item.key)) return { ...item, title, status: "imported", match: null, categoryId };
    if (!can(ctx.subject, "expense.createOn", { householdId: ctx.householdId, spentOn: item.date })) {
      return { ...item, title, status: "closed", match: null, categoryId };
    }
    const match = typedInBySlot.get(`${item.date}|${cents(item.amount)}`)?.shift();
    if (match) return { ...item, title, status: "possibleDuplicate", match: match === NO_EXPENSE_TITLE ? "" : match, categoryId };
    return { ...item, title, status: "new", match: null, categoryId };
  });
  return { otherCategoryId, rows };
}

const importSchema = z.object({
  paidByUserId: z.string(),
  rows: z
    .array(
      z.object({
        key: z.string().regex(/^[0-9a-f]{64}$/),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        title: z.string().max(500),
        amount: z.number().positive().max(1_000_000_000),
        categoryId: z.union([z.string().regex(UUID_PATTERN), z.literal(NEW_OTHER_CATEGORY)]),
      }),
    )
    .min(1)
    .max(MAX_STATEMENT_ROWS),
});

export type ImportInput = z.input<typeof importSchema>;

export type ImportResult = {
  imported: number;
  /** Already in the app (imported meanwhile, or twice in the request). */
  alreadyImported: number;
  /** Dated in a month closed for changes. */
  closed: number;
};

/**
 * The id of the household's "Other" category: an archived one is restored; without one, it's
 * created with `name` (in the importer's language). Another import creating it at the same moment
 * is fine: the name is unique per household, so the second insert does nothing and finds the first.
 */
async function ensureOtherCategory(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], householdId: string, name: string) {
  const found = await findOtherCategory(tx, householdId);
  if (found) {
    if (found.isArchived) await tx.update(category).set({ isArchived: false }).where(eq(category.id, found.id));
    return found.id;
  }
  const [created] = await tx.insert(category).values({ householdId, name }).onConflictDoNothing().returning({ id: category.id });
  if (created) return created.id;
  const raced = await findOtherCategory(tx, householdId);
  if (!raced) throw new Error("The Other category could not be created");
  return raced.id;
}

/** Adds the chosen statement rows as expenses. Rows imported before are skipped, not added twice. */
export async function importStatement(ctx: ServiceContext, input: unknown): Promise<ServiceResult<ImportResult>> {
  authorize(ctx.subject, "expense.create");
  const parsed = importSchema.safeParse(input);
  // The page only sends rows it got from the preview, each with a category chosen from the list.
  if (!parsed.success) return badRequest("import.errors.invalid");
  const { rows, paidByUserId } = parsed.data;
  const today = todayIn(ctx.timezone);

  const [categories, payerRole] = await Promise.all([
    db
      .select({ id: category.id })
      .from(category)
      .where(and(eq(category.householdId, ctx.householdId), eq(category.isArchived, false))),
    paidByUserId ? findMemberRole(ctx.householdId, paidByUserId) : null,
  ]);
  const categoryIds = new Set([...categories.map(row => row.id), NEW_OTHER_CATEGORY]);
  if (rows.some(row => !categoryIds.has(row.categoryId))) return conflict("import.errors.categoryGone");
  if (paidByUserId && !payerRole) return conflict("import.errors.memberGone");
  if (rows.some(row => parseStatementDate(row.date) !== row.date || row.date > today)) {
    return badRequest("import.errors.invalid");
  }

  const open = rows.filter(row => can(ctx.subject, "expense.createOn", { householdId: ctx.householdId, spentOn: row.date }));
  const values = open.map(row => ({
    householdId: ctx.householdId,
    categoryId: row.categoryId,
    title: titleOf(cleanDescription(row.title)) || NO_EXPENSE_TITLE,
    amount: cents(row.amount) / 100,
    spentOn: row.date,
    paidByUserId: paidByUserId || null,
    createdByUserId: ctx.user.id,
    importKey: row.key,
  }));
  const needsOther = values.some(row => row.categoryId === NEW_OTHER_CATEGORY);
  const otherName = needsOther ? (await getTranslations("budget"))("defaultCategories.other") : "";
  // One statement, one transaction: the "Other" category (if it's new) and all the expenses, or
  // (if the database fails) none of it. A key that's already there is skipped instead of failing the rest.
  const inserted = values.length
    ? await db.transaction(async tx => {
        if (needsOther) {
          const otherId = await ensureOtherCategory(tx, ctx.householdId, otherName);
          for (const row of values) if (row.categoryId === NEW_OTHER_CATEGORY) row.categoryId = otherId;
        }
        return tx
          .insert(expense)
          .values(values)
          .onConflictDoNothing({ target: [expense.householdId, expense.importKey] })
          .returning({ categoryId: expense.categoryId, spentOn: expense.spentOn });
      })
    : [];

  if (inserted.length) {
    const thisMonth = new Set(inserted.filter(row => row.spentOn.slice(0, 7) === today.slice(0, 7)).map(row => row.categoryId));
    const alerts = await Promise.allSettled(
      [...thisMonth].map(categoryId =>
        checkBudgetAlert({ householdId: ctx.householdId, categoryId, spentOn: today, today, currency: ctx.currency }),
      ),
    );
    // The expenses are saved either way; a missed alert isn't worth failing the import for.
    for (const alert of alerts) if (alert.status === "rejected") console.error("Budget alert check failed", alert.reason);
    revalidatePath("/");
    revalidatePath("/transactions");
    if (needsOther) revalidatePath("/categories");
    await announce(ctx, "expenses", liveMessage("expensesImported", { name: ctx.user.name, count: inserted.length }));
  }
  return ok({ imported: inserted.length, alreadyImported: values.length - inserted.length, closed: rows.length - open.length });
}
