import ExcelJS from "exceljs";
import { authFile, expect, test } from "./fixtures.ts";
import { monthStart, today } from "./helpers/dates.ts";
import { resetHousehold, sql } from "./helpers/db.ts";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const { householdId, categoryIds } = await resetHousehold();
  const insert = (household: string, category: string, title: string, amount: number, spentOn: string) =>
    sql("INSERT INTO expense (household_id, category_id, title, amount, spent_on) VALUES ($1, $2, $3, $4, $5)", [
      household,
      category,
      title,
      amount,
      spentOn,
    ]);
  await insert(householdId, categoryIds.Groceries, "This month's shop", 80, monthStart(today(), 0));
  await insert(householdId, categoryIds.Transport, "Last month's bus pass", 30, monthStart(today(), -1));

  // Another household with spending in the same month: none of it may end up in the file.
  const other = (await sql<{ id: string }>(`INSERT INTO household (name) VALUES ('Someone else') RETURNING id`)).rows[0].id;
  const otherCategory = (await sql<{ id: string }>(`INSERT INTO category (household_id, name) VALUES ($1, 'Secret') RETURNING id`, [other]))
    .rows[0].id;
  await insert(other, otherCategory, "Not yours", 999, monthStart(today(), 0));
});

/** The titles in the Expenses sheet of a downloaded file (column C; column A is the hidden id). */
async function expenseTitles(path: string) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  const titles: unknown[] = [];
  workbook.getWorksheet("Expenses")!.eachRow((row, number) => {
    if (number > 1 && row.getCell(1).value) titles.push(row.getCell(3).value);
  });
  return titles;
}

test("owner downloads this month's report, with only their household's data", async ({ page }) => {
  await page.goto("/insights");
  const form = page.locator("#export");
  await expect(form.getByRole("heading", { name: "Download a report" })).toBeVisible();
  await expect(form.getByLabel("Period")).toHaveValue("thisMonth");

  const [download] = await Promise.all([page.waitForEvent("download"), form.getByRole("button", { name: "Download Excel" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^household-hub-\d{4}-\d{2}-01_\d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(await expenseTitles(await download.path())).toEqual(["This month's shop"]);
});

test("a custom range covers both days, and a backwards one is explained", async ({ page }) => {
  await page.goto("/insights");
  const form = page.locator("#export");
  await form.getByLabel("Period").selectOption("custom");
  await form.getByLabel("From").fill(monthStart(today(), -1));
  await form.getByLabel("To").fill(today());
  const [download] = await Promise.all([page.waitForEvent("download"), form.getByRole("button", { name: "Download Excel" }).click()]);
  expect(await expenseTitles(await download.path())).toEqual(["Last month's bus pass", "This month's shop"]);

  // The browser's own min= check would stop this in the form; a hand-made link reaches the server.
  await page.goto(`/api/export?period=custom&from=${today()}&to=${monthStart(today(), -1)}`);
  await expect(page).toHaveURL(/\/insights\?.*exportError=errors\.fromAfterTo/);
  // Within the form: Next.js has its own (empty) role="alert" route announcer on every page.
  await expect(page.locator("#export").getByRole("alert")).toHaveText("The start date is after the end date.");
  // What was chosen is kept.
  await expect(page.locator("#export").getByLabel("Period")).toHaveValue("custom");
});

test.describe("viewer", () => {
  test.use({ storageState: authFile("viewer") });

  test("doesn't see the form, and the server refuses the file", async ({ page, request }) => {
    await page.goto("/insights");
    await expect(page.getByRole("heading", { name: "Where the money goes." })).toBeVisible();
    await expect(page.getByText("Download a report")).toHaveCount(0);
    expect((await request.get("/api/export?period=all")).status()).toBe(403);
  });
});
