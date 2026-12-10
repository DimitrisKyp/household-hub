// Connecting a bank on the Finances page (through the Enable Banking stand-in, e2e/bank-stub.mts):
// setting up the household's own Enable Banking application, the bank login round trip, balances on
// Finances and the dashboard, the review list (import one payment, dismiss a
// transfer), Sync now, who sees what, and removing the bank.
import { generateKeyPairSync } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { confirmDialog, authFile, expect, test } from "./fixtures.ts";
import { resetHousehold, sql } from "./helpers/db.ts";

test.describe.configure({ mode: "serial" });

let householdId: string;
// A throwaway key: the stand-in only checks that calls are signed.
const bankKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();

test.beforeAll(async () => {
  householdId = (await resetHousehold()).householdId;
});

test("connects a bank, shows its balance and turns its payments into expenses", async ({ page }) => {
  // The old Bank page's address leads to Finances.
  await page.goto("/bank");
  await expect(page).toHaveURL(/\/budget$/);
  await expect(page.getByRole("heading", { name: "Income sources" })).toBeVisible();
  await expect(page.getByText("No bank connected yet: connect one below.")).toBeVisible();

  // Optional set-up: nothing but the intro until the owner chooses to.
  await expect(page.getByLabel("Application id")).toHaveCount(0);
  await page.getByRole("button", { name: "Set up bank connections" }).click();
  await expect(page.getByText("http://localhost:3100/api/bank/callback")).toBeVisible();
  // Checked before saving: not a key, then a key Enable Banking doesn't accept for this id.
  await page.getByLabel("Application id").fill("e2e-wrong-app");
  await page.getByLabel("Private key (.pem)").fill("not a key");
  await page.getByRole("button", { name: "Save and check" }).click();
  await expect(page.getByText("That isn't an RSA private key in .pem form.")).toBeVisible();
  await page.getByLabel("Private key (.pem)").fill(bankKey);
  await page.getByRole("button", { name: "Save and check" }).click();
  await expect(page.getByText("Enable Banking didn't accept this id and key")).toBeVisible();
  await page.getByLabel("Application id").fill("e2e-household-app");
  await page.getByRole("button", { name: "Save and check" }).click();
  await expect(page.getByText("Saved: E2E Household App. Now choose your bank.")).toBeVisible();
  await expect(page.getByText("Your Enable Banking application: E2E Household App.")).toBeVisible();
  // Only the encrypted key is stored.
  const [saved] = (
    await sql<{ key: string }>("SELECT private_key_encrypted AS key FROM bank_credential WHERE household_id = $1", [householdId])
  ).rows;
  expect(saved.key).toMatch(/^v1\./);
  expect(saved.key).not.toContain("PRIVATE KEY");
  await expect(page.getByRole("link", { name: "Piraeus Bank" })).toBeVisible();

  // The "bank login" sends the browser straight back with a code.
  await page.getByRole("link", { name: "Alpha Bank" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Connected: 1 account." })).toBeVisible();
  // The notice comes from ?connected=1, which then leaves the address: a refresh won't repeat it.
  await expect(page).toHaveURL(/\/budget$/);
  // The available balance, not the booked one; only the end of the IBAN.
  await expect(page.getByRole("main")).toContainText("Bank balance€1,234.56");
  await expect(page.getByText("Alpha Current")).toBeVisible();
  await expect(page.getByText("GR16 •••• 0695")).toBeVisible();
  // Already connected: not offered again.
  await expect(page.getByRole("link", { name: "Alpha Bank" })).toHaveCount(0);

  // Finances links to the review, on the import page: this month's money going out (the salary
  // isn't spending), then last month's on request.
  await page.getByRole("link", { name: "3 bank transactions to review →" }).click();
  await expect(page).toHaveURL(/\/transactions\/import#from-your-bank$/);
  await expect(page.getByRole("checkbox", { name: /^Import BAKERY/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Show 1 from earlier months" }).click();
  await expect(page.getByRole("checkbox", { name: /^Import BAKERY/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Import SUPERMARKET AB/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Import TRANSFER TO SAVINGS/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Import SALARY/ })).toHaveCount(0);

  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(" ")).join(", ")}`)).toEqual([]);

  // One category for every selected row, even those that already had a suggestion.
  await page.getByRole("checkbox", { name: /^Import TRANSFER TO SAVINGS/ }).uncheck();
  await page.getByLabel("Category for the selected rows").selectOption({ label: "Groceries" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("combobox", { name: "Category of SUPERMARKET AB" }).locator("option:checked")).toHaveText("Groceries");
  await expect(page.getByRole("combobox", { name: "Category of BAKERY" }).locator("option:checked")).toHaveText("Groceries");
  await page.getByRole("button", { name: "Import 2 expenses" }).click();
  await expect(page.getByText("Imported 2 expenses.")).toBeVisible();
  const { rows } = await sql<{ title: string; amount: string }>(
    "SELECT title, amount::text FROM expense WHERE household_id = $1 AND import_key IS NOT NULL ORDER BY amount",
    [householdId],
  );
  expect(rows).toEqual([
    { title: "BAKERY", amount: "15.00" },
    { title: "SUPERMARKET AB", amount: "42.00" },
  ]);

  // The transfer is left: dismiss it.
  await page.getByRole("button", { name: "Back to the list" }).click();
  await expect(page.getByRole("checkbox", { name: /^Import SUPERMARKET AB/ })).toHaveCount(0);
  await page.getByRole("checkbox", { name: /^Import TRANSFER TO SAVINGS/ }).check();
  await page.getByRole("button", { name: "Dismiss 1" }).click();
  await expect(page.getByText("Nothing new to review.")).toBeVisible();

  // Syncing again (on Finances) brings nothing back that was imported or dismissed.
  await page.goto("/budget");
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Up to date." })).toBeVisible();
  await page.goto("/transactions/import");
  await expect(page.getByText("Nothing new this month.")).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Bank accounts" })).toBeVisible();
  await expect(page.getByText("Total: €1,234.56")).toBeVisible();
});

test.describe("as a viewer", () => {
  test.use({ storageState: authFile("viewer") });

  test("sees the balances, but can't connect, sync or import", async ({ page }) => {
    await page.goto("/budget");
    await expect(page.getByRole("main")).toContainText("Bank balance€1,234.56");
    await expect(page.getByRole("button", { name: "Sync now" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Remove Alpha Bank" })).toHaveCount(0);
    await page.goto("/transactions/import");
    await expect(page.getByRole("heading", { name: "From your bank" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Connect a bank" })).toHaveCount(0);
  });
});

test.describe("as an editor", () => {
  test.use({ storageState: authFile("editor") });

  test("can't start a bank connection, even with the address", async ({ page }) => {
    await page.goto("/api/bank/connect?bank=Piraeus%20Bank");
    await expect(page.getByRole("alert").filter({ hasText: "Couldn't start the connection to the bank" })).toBeVisible();
    await expect(page).toHaveURL(/\/budget$/);
  });
});

test("ignores a bank answer this browser didn't ask for", async ({ page }) => {
  await page.goto("/api/bank/callback?code=someone-elses&state=forged");
  await expect(page.getByRole("alert").filter({ hasText: "didn't come from this browser" })).toBeVisible();
  await expect(page).toHaveURL(/\/budget$/);
});

test("removing the bank keeps the imported expenses", async ({ page }) => {
  await page.goto("/budget");
  await page.getByRole("button", { name: "Remove Alpha Bank" }).click();
  await confirmDialog(page);
  await expect(page.getByText("Alpha Current")).toHaveCount(0);
  const [{ count }] = (await sql<{ count: string }>("SELECT count(*)::text FROM bank_account WHERE household_id = $1", [householdId])).rows;
  expect(count).toBe("0");
  const imported = await sql("SELECT 1 FROM expense WHERE household_id = $1 AND import_key IS NOT NULL", [householdId]);
  expect(imported.rowCount).toBe(2);
});

test("removing the household's Enable Banking application asks for the set-up again", async ({ page }) => {
  await page.goto("/budget");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await confirmDialog(page);
  await expect(page.getByRole("button", { name: "Set up bank connections" })).toBeVisible();
  const gone = await sql("SELECT 1 FROM bank_credential WHERE household_id = $1", [householdId]);
  expect(gone.rowCount).toBe(0);
});
