// Importing a bank statement: preview (suggested categories, money in left out, a possible
// duplicate of an expense typed in by hand), import, and importing the same file again.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { authFile, expect, test } from "./fixtures.ts";
import { dayOf, monthStart, today } from "./helpers/dates.ts";
import { resetHousehold, sql } from "./helpers/db.ts";

test.describe.configure({ mode: "serial" });

const day = today();
const earlier = dayOf(monthStart(day, -1), 5);
const greek = (isoDate: string) => isoDate.split("-").reverse().join("/");

// As a Greek bank exports it: account details first, ";" between fields, amounts as "1.500,00".
const STATEMENT = [
  "Λογαριασμός;GR12 0110 1230 0000 1234 5678 901",
  "",
  "Ημερομηνία;Αιτιολογία;Ποσό;Υπόλοιπο",
  `${greek(earlier)};ΚΙΝΗΜΑΤΟΓΡΑΦΟΣ;-9,00;2.000,00`,
  `${greek(day)};VODAFONE;-30,00;1.970,00`,
  `${greek(day)};ΛΑΪΚΗ ΑΓΟΡΑ;-12,00;1.958,00`,
  `${greek(day)};ΜΙΣΘΟΔΟΣΙΑ;1.500,00;3.458,00`,
  `${greek(day)};ΑΓΟΡΑ ΚΑΡΤΑΣ XXXX1234 ΦΟΥΡΝΟΣ;-3,20;3.454,80`,
  `${greek(day)};ΠΕΡΙΠΤΕΡΟ;-1,50;3.453,30`,
].join("\r\n");

let householdId: string;

test.beforeAll(async () => {
  const household = await resetHousehold();
  householdId = household.householdId;
  const { categoryIds, userIds } = household;
  // Last month's phone bill: the import suggests its category for "VODAFONE".
  await sql("INSERT INTO expense (household_id, category_id, title, amount, spent_on, paid_by_user_id) VALUES ($1, $2, $3, $4, $5, $6)", [
    householdId,
    categoryIds.Bills,
    "Vodafone",
    30,
    earlier,
    userIds.owner,
  ]);
  // Typed in by hand today: the statement's €12.00 on the same day is probably this.
  await sql("INSERT INTO expense (household_id, category_id, title, amount, spent_on, paid_by_user_id) VALUES ($1, $2, $3, $4, $5, $6)", [
    householdId,
    categoryIds.Groceries,
    "Market",
    12,
    day,
    userIds.owner,
  ]);
});

async function readStatement(page: Page) {
  await page.getByLabel("Statement file").setInputFiles({ name: "statement.csv", mimeType: "text/csv", buffer: Buffer.from(STATEMENT) });
  await page.getByRole("button", { name: "Read statement" }).click();
}

test("imports the money going out of a statement, once", async ({ page }) => {
  await page.goto("/transactions");
  await page.getByRole("link", { name: "Import a bank statement" }).click();
  await expect(page.getByRole("heading", { name: "Import a bank statement." })).toBeVisible();

  await readStatement(page);
  const status = page.getByRole("status").filter({ hasText: "payments from" });
  await expect(status).toContainText("5 payments from");
  await expect(status).toContainText("1 incoming payment is left out.");
  await expect(status).toContainText("1 may already be in the app");
  await expect(page.getByText(/Read with: date “Ημερομηνία”, description “Αιτιολογία”, amount “Ποσό”/)).toBeVisible();

  // The category used for "Vodafone" before; the possible duplicate is shown but not selected.
  await expect(page.getByRole("combobox", { name: "Category of VODAFONE" })).toHaveValue(/.+/);
  await expect(page.getByRole("combobox", { name: "Category of VODAFONE" }).locator("option:checked")).toHaveText("Bills");
  await expect(page.getByRole("checkbox", { name: /^Import ΛΑΪΚΗ ΑΓΟΡΑ/ })).not.toBeChecked();
  await expect(page.getByText("Matches “Market”")).toBeVisible();
  // Card numbers are dropped from the description.
  await expect(page.getByRole("checkbox", { name: /^Import ΑΓΟΡΑ ΚΑΡΤΑΣ ΦΟΥΡΝΟΣ/ })).toBeChecked();

  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(" ")).join(", ")}`)).toEqual([]);

  // Rows with nothing to go by start in "Other" (new here: the household has none yet), and can be changed.
  const bakery = page.getByRole("combobox", { name: "Category of ΑΓΟΡΑ ΚΑΡΤΑΣ ΦΟΥΡΝΟΣ" });
  await expect(bakery.locator("option:checked")).toHaveText("Other");
  await expect(page.getByRole("combobox", { name: "Category of ΠΕΡΙΠΤΕΡΟ" }).locator("option:checked")).toHaveText("Other");
  await bakery.selectOption({ label: "Groceries" });

  // Only this month's rows: the cinema from last month drops out of the table and the import.
  await expect(page.getByText("Showing 5 of 5.")).toBeVisible();
  await page.getByLabel("From").fill(day);
  await expect(page.getByText("Showing 4 of 5.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /^Import ΚΙΝΗΜΑΤΟΓΡΑΦΟΣ/ })).toHaveCount(0);
  await expect(page.getByText("3 expenses selected, €34.70.")).toBeVisible();
  await page.getByRole("button", { name: "Import 3 expenses" }).click();
  await expect(page.getByText("Imported 3 expenses.")).toBeVisible();

  const { rows } = await sql<{ title: string; amount: string; name: string }>(
    `SELECT e.title, e.amount::text, c.name FROM expense e JOIN category c ON c.id = e.category_id
     WHERE e.household_id = $1 AND e.import_key IS NOT NULL ORDER BY e.amount`,
    [householdId],
  );
  expect(rows).toEqual([
    { title: "ΠΕΡΙΠΤΕΡΟ", amount: "1.50", name: "Other" },
    { title: "ΑΓΟΡΑ ΚΑΡΤΑΣ ΦΟΥΡΝΟΣ", amount: "3.20", name: "Groceries" },
    { title: "VODAFONE", amount: "30.00", name: "Bills" },
  ]);

  // The same statement again: nothing new to import.
  await page.getByRole("button", { name: "Import another statement" }).click();
  await readStatement(page);
  await expect(page.getByRole("status").filter({ hasText: "payments from" })).toContainText("3 were imported before.");
  await expect(page.getByRole("checkbox", { name: /^Import VODAFONE/ })).toBeDisabled();
  // Only the cinema, which the date filter left out, is still new.
  await expect(page.getByRole("button", { name: "Import 1 expense" })).toBeEnabled();
});

test("explains files it can't read", async ({ page }) => {
  await page.goto("/transactions/import");
  await page
    .getByLabel("Statement file")
    .setInputFiles({ name: "statement.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") });
  await page.getByRole("button", { name: "Read statement" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toContainText("That file type can't be read (PDF or old Excel).");

  await page
    .getByLabel("Statement file")
    .setInputFiles({ name: "notes.csv", mimeType: "text/csv", buffer: Buffer.from("Name;Notes\na;b\n") });
  await page.getByRole("button", { name: "Read statement" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toContainText("No date and amount columns were found");
});

test.describe("as a viewer", () => {
  test.use({ storageState: authFile("viewer") });

  test("viewers don't get the import", async ({ page }) => {
    await page.goto("/transactions");
    await expect(page.getByRole("heading", { name: "Every expense, searchable." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Import a bank statement" })).toHaveCount(0);
    await page.goto("/transactions/import");
    await expect(page.getByText("Only the owner and editors can import statements.")).toBeVisible();
  });
});
