// The attribute-based rules (lib/policy.ts) seen by an editor: closed months, deleting only their
// own expenses (or anyone's in its first 24 hours), and withdrawals only from their own goals.
import { authFile, expect, test } from "./fixtures.ts";
import { monthStart, today } from "./helpers/dates.ts";
import { resetHousehold, sql, type TestHousehold } from "./helpers/db.ts";

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("editor") });

let ids: TestHousehold;
test.beforeAll(async () => {
  ids = await resetHousehold();
  // `age` is how long ago it was added, e.g. "2 days" (a Postgres interval).
  const add = (title: string, createdBy: string, age: string) =>
    sql(
      `INSERT INTO expense (household_id, category_id, title, amount, spent_on, created_by_user_id, created_at)
       VALUES ($1, $2, $3, 10, $4, $5, now() - $6::interval)`,
      [ids.householdId, ids.categoryIds.Groceries, title, today(), createdBy, age],
    );
  await add("Editor's own, last week", ids.userIds.editor, "7 days");
  await add("Owner's, just now", ids.userIds.owner, "1 hour");
  await add("Owner's, two days ago", ids.userIds.owner, "2 days");

  await sql(`INSERT INTO goal (household_id, name, target_amount, owner_user_id) VALUES ($1, 'Editor goal', 500, $2)`, [
    ids.householdId,
    ids.userIds.editor,
  ]);
  await sql(`INSERT INTO goal (household_id, name, target_amount, owner_user_id) VALUES ($1, 'Owner goal', 500, $2)`, [
    ids.householdId,
    ids.userIds.owner,
  ]);
});

test("an editor deletes their own expenses and recent ones, not someone else's older ones", async ({ page }) => {
  await page.goto("/transactions");
  const row = (title: string) => page.getByRole("row").filter({ hasText: title });
  await expect(row("Editor's own, last week").getByRole("button", { name: /^Delete/ })).toBeVisible();
  await expect(row("Owner's, just now").getByRole("button", { name: /^Delete/ })).toBeVisible();
  await expect(row("Owner's, two days ago").getByRole("button", { name: /^Delete/ })).toHaveCount(0);
  await expect(row("Owner's, two days ago")).toContainText("Locked");
  await expect(page.getByText("You can change or delete expenses you added")).toBeVisible();

  // The window can close while the page is open: the server checks again and says why.
  await sql(`UPDATE expense SET created_at = now() - interval '25 hours' WHERE title = 'Owner''s, just now'`);
  page.once("dialog", dialog => dialog.accept());
  await row("Owner's, just now")
    .getByRole("button", { name: /^Delete/ })
    .click();
  await expect(row("Owner's, just now").getByRole("alert")).toContainText("You can't delete this expense any more");
  const { rows } = await sql(`SELECT count(*)::int AS n FROM expense WHERE title = 'Owner''s, just now'`);
  expect(rows).toEqual([{ n: 1 }]);
});

test("an editor can't add an expense to a closed month, even past the date picker", async ({ page }) => {
  await page.goto("/");
  const date = page.getByLabel("Date");
  // The picker starts at the 1st of last month.
  await expect(date).toHaveAttribute("min", monthStart(today(), -1));

  // A stale page or a hand-made request has no such limit: the server is what stops it.
  await date.evaluate(input => input.removeAttribute("min"));
  await page.getByLabel("Amount").fill("12");
  await page.getByLabel("Category").selectOption({ label: "Groceries" });
  await date.fill(monthStart(today(), -2));
  await page.getByRole("button", { name: "Add expense" }).click();
  await expect(page.getByText("That month is closed for changes.")).toBeVisible();
  const { rows } = await sql(`SELECT count(*)::int AS n FROM expense WHERE spent_on = $1`, [monthStart(today(), -2)]);
  expect(rows).toEqual([{ n: 0 }]);
});

test("an editor withdraws only from their own goal", async ({ page }) => {
  await page.goto("/goals");
  const card = (name: string) => page.getByRole("article").filter({ hasText: name });
  await expect(card("Editor goal").getByRole("button", { name: "Withdraw" })).toBeVisible();
  await expect(card("Owner goal").getByRole("button", { name: "Withdraw" })).toHaveCount(0);
  // Adding money is still open to every editor.
  await expect(card("Owner goal").getByRole("button", { name: "Add money" })).toBeVisible();
});
