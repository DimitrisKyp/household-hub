// Bills when two people act at once, and what happens to a bill's alerts once it's no longer due.
import pg from "pg";
import { E2E_CRON_SECRET, testDatabaseUrl } from "./env.mts";
import { authFile, confirmDialog, expect, test } from "./fixtures.ts";
import { today } from "./helpers/dates.ts";
import { resetHousehold, sql, type TestHousehold } from "./helpers/db.ts";

const tomorrow = () => new Date(Date.parse(`${today()}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

let ids: TestHousehold;
test.beforeEach(async () => {
  ids = await resetHousehold();
  await sql(
    `INSERT INTO recurring_item (household_id, type, title, amount, category_id, starts_on, due_on)
     VALUES ($1, 'expense', 'Rent', 900, $2, $3, $3)`,
    [ids.householdId, ids.categoryIds.Housing, today()],
  );
});

const count = async (query: string) => (await sql<{ n: number }>(query)).rows[0].n;
const unreadAlerts = () => count(`SELECT count(*)::int AS n FROM notification WHERE type = 'reminder' AND read_at IS NULL`);

test("two people marking a bill as paid at the same moment log it once", async ({ page, browser }) => {
  const other = await browser.newContext({ storageState: authFile("editor") });
  const otherPage = await other.newPage();
  const pages = [page, otherPage];
  // Holding the bill's row makes both requests read it as unpaid and then wait to change it.
  const lock = new pg.Client({ connectionString: testDatabaseUrl() });
  await lock.connect();
  try {
    await Promise.all(pages.map(item => item.goto("/reminders")));
    await lock.query("BEGIN");
    await lock.query("SELECT 1 FROM recurring_item WHERE title = 'Rent' FOR UPDATE");
    await Promise.all(pages.map(item => item.getByRole("button", { name: "Mark Rent as paid" }).click()));
    await expect
      .poll(() => count(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`))
      .toBe(2);
    await lock.query("COMMIT");

    await Promise.all(pages.map(item => expect(item.getByText(/Rent marked as paid|Someone already marked it as paid/)).toBeVisible()));
    expect(await count("SELECT count(*)::int AS n FROM expense")).toBe(1);
  } finally {
    await lock.end();
    await other.close();
  }
});

test.describe("a bill's alerts", () => {
  test.beforeEach(async ({ request }) => {
    const job = await request.get("/api/cron/reminders", { headers: { Authorization: `Bearer ${E2E_CRON_SECRET}` } });
    expect(job.status()).toBe(200);
    // The owner and the editor.
    expect(await unreadAlerts()).toBe(2);
  });

  test("are cleared when the bill is removed", async ({ page }) => {
    await page.goto("/categories");
    await page.getByRole("button", { name: "Remove Rent" }).click();
    await confirmDialog(page);
    await expect.poll(() => count("SELECT count(*)::int AS n FROM recurring_item")).toBe(0);
    await expect.poll(unreadAlerts).toBe(0);
  });

  test("are cleared when its reminder is removed", async ({ page }) => {
    await page.goto("/reminders");
    const rent = page.getByRole("listitem").filter({ hasText: "Rent" });
    await rent.getByText("Change reminder").click();
    await rent.getByRole("button", { name: "Remove the reminder for Rent" }).click();
    await expect(rent).toContainText("No reminder");
    await expect.poll(unreadAlerts).toBe(0);
  });

  test("stay when the reminder is saved with the same date, and are cleared when it moves", async ({ page }) => {
    await page.goto("/reminders");
    const rent = page.getByRole("listitem").filter({ hasText: "Rent" });
    await rent.getByText("Change reminder").click();
    await rent.getByLabel("Remind me").selectOption({ label: "3 days before" });
    await rent.getByRole("button", { name: "Save reminder" }).click();
    await expect(rent.getByText("Reminder saved for Rent.")).toBeVisible();
    expect(await unreadAlerts()).toBe(2);

    await rent.getByLabel("Next due date").fill(tomorrow());
    await rent.getByRole("button", { name: "Save reminder" }).click();
    await expect.poll(unreadAlerts).toBe(0);
  });
});
