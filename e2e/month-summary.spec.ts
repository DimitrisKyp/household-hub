// The AI month summary on the Insights page. The "model" is the Gemini stand-in in e2e/ai-stub.mts:
// it streams a fixed answer, and refuses requests that don't look like the app's (model, streaming,
// JSON schema).
import { MARKET_STUB_URL } from "./env.mts";
import { authFile, expect, test } from "./fixtures.ts";
import { formatMonth, monthStart, today } from "./helpers/dates.ts";
import { resetHousehold, sql } from "./helpers/db.ts";

test.describe.configure({ mode: "serial" });

let householdId = "";
let groceriesId = "";
const thisMonth = () => monthStart(today(), 0);

test.beforeAll(async () => {
  const { householdId: id, categoryIds } = await resetHousehold();
  householdId = id;
  groceriesId = categoryIds.Groceries;
  const insert = (category: string, title: string, amount: number) =>
    sql("INSERT INTO expense (household_id, category_id, title, amount, spent_on) VALUES ($1, $2, $3, $4, $5)", [
      householdId,
      category,
      title,
      amount,
      thisMonth(),
    ]);
  await insert(categoryIds.Groceries, "Big shop", 700); // over the €650 limit
  await insert(categoryIds.Transport, "Bus pass", 40);
});

/** How the stand-in answers the next Gemini requests (GeminiScript in e2e/ai-stub.mts). */
const scriptGemini = (...steps: string[]) => fetch(`${MARKET_STUB_URL}/__gemini/${steps.join(",")}`, { method: "POST" });

const summaries = async () => Number((await sql<{ n: string }>("SELECT count(*) AS n FROM month_summary")).rows[0].n);

test("owner has the month summarized, streamed in, with flags linking to the transactions", async ({ page }) => {
  await page.goto("/insights");
  const panel = page.getByRole("region", { name: `Summary of ${formatMonth(thisMonth())}` });
  await expect(page.getByRole("heading", { name: "Month in review (AI)" })).toBeVisible();
  // Which model writes it, and where the data goes.
  await expect(page.getByText(/Written by an AI model \(Gemini 3\.5 Flash-Lite\).*sent to Google/)).toBeVisible();
  await expect(panel).toContainText("No summary of this month yet.");

  await page.getByRole("button", { name: `Summarize ${formatMonth(thisMonth())}` }).click();
  // One announcement when it's ready, not every word as it arrives.
  await expect(page.getByRole("status").filter({ hasText: "The summary is ready." })).toHaveCount(1);
  await expect(panel.getByRole("heading", { name: "Groceries ran over this month." })).toBeVisible();
  await expect(panel).toContainText("mostly on groceries");

  // The most severe flag first, whatever order the model wrote them in.
  const flags = panel.getByRole("list", { name: "Unusual this month" }).getByRole("listitem");
  await expect(flags).toHaveCount(2);
  await expect(flags.first()).toContainText("Needs attention");
  await expect(flags.first()).toContainText("Groceries over the limit");
  // c1 is Groceries; the made-up e999 was dropped, so the link is to that category's transactions.
  await expect(flags.first().getByRole("link", { name: "See these in Transactions" })).toHaveAttribute(
    "href",
    new RegExp(`/transactions\\?from=${thisMonth()}&to=.*&category=${groceriesId}$`),
  );
  // A flag without references has no link.
  await expect(flags.nth(1).getByRole("link")).toHaveCount(0);

  await expect(panel).toContainText("Up to date with the month's expenses.");
  await expect(page.getByRole("button", { name: /Summarize|Write it again/ })).toHaveCount(0);
  expect(await summaries()).toBe(1);

  // Kept: it's there after a reload, without asking the model again.
  await page.reload();
  await expect(panel.getByRole("heading", { name: "Groceries ran over this month." })).toBeVisible();
  expect(await summaries()).toBe(1);
});

test("the same data again is answered from storage, at no cost", async ({ page }) => {
  await page.goto("/insights");
  const answer = await page.evaluate(
    async month => {
      const response = await fetch("/api/insights/summary", { method: "POST", body: JSON.stringify({ month }) });
      return response.text();
    },
    thisMonth().slice(0, 7),
  );
  expect(answer.trim().split("\n")).toHaveLength(1);
  expect(JSON.parse(answer)).toMatchObject({ type: "done", summary: { content: { headline: "Groceries ran over this month." } } });
  expect(await summaries()).toBe(1);
});

test("a new expense makes the summary outdated, and it can be written again", async ({ page }) => {
  await sql("INSERT INTO expense (household_id, category_id, title, amount, spent_on) VALUES ($1, $2, 'Snacks', 12, $3)", [
    householdId,
    groceriesId,
    thisMonth(),
  ]);
  await page.goto("/insights");
  await expect(page.getByText("Expenses have changed since then.")).toBeVisible();
  await page.getByRole("button", { name: "Write it again" }).click();
  await expect(page.getByText("Up to date with the month's expenses.")).toBeVisible();
  expect(await summaries()).toBe(2);
});

test("an overloaded model is tried again, and a used-up free quota says to wait", async ({ page }) => {
  const addExpense = (title: string) =>
    sql("INSERT INTO expense (household_id, category_id, title, amount, spent_on) VALUES ($1, $2, $3, 3, $4)", [
      householdId,
      groceriesId,
      title,
      thisMonth(),
    ]);
  await addExpense("Coffee");
  await scriptGemini("overloaded");
  await page.goto("/insights");
  await page.getByRole("button", { name: "Write it again" }).click();
  await expect(page.getByText("Up to date with the month's expenses.")).toBeVisible();
  expect(await summaries()).toBe(3);

  await addExpense("Tea");
  await scriptGemini("quota");
  await page.reload();
  await page.getByRole("button", { name: "Write it again" }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("The AI service is busy right now. Please try again in a minute.");
  // Nothing was stored, and the old summary is still shown.
  expect(await summaries()).toBe(3);
  await expect(page.getByRole("heading", { name: "Groceries ran over this month." })).toBeVisible();
});

test("an empty month has nothing to summarize", async ({ page }) => {
  await page.goto(`/insights?month=${monthStart(today(), -1).slice(0, 7)}`);
  await expect(page.getByText("No expenses in this month to summarize.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Summarize/ })).toHaveCount(0);
});

test("the daily limit stops more requests", async ({ page }) => {
  // Make the saved one outdated, and use up the day's requests.
  await sql("INSERT INTO expense (household_id, category_id, title, amount, spent_on) VALUES ($1, $2, 'More snacks', 5, $3)", [
    householdId,
    groceriesId,
    thisMonth(),
  ]);
  await sql(
    `INSERT INTO month_summary (household_id, month, locale, content, data_hash, model, input_tokens, output_tokens)
     SELECT $1, $2, 'en', '{"headline":"Old","summary":"Old","flags":[]}', 'old', 'claude-haiku-5-5', 1, 1 FROM generate_series(1, 10)`,
    [householdId, monthStart(today(), -2)],
  );
  await page.goto("/insights");
  await page.getByRole("button", { name: "Write it again" }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(
    "Your household has had 10 summaries written today, the daily limit. Please try again tomorrow.",
  );
});

test("the request only comes from the app's own pages", async ({ request }) => {
  const response = await request.post("/api/insights/summary", {
    data: { month: thisMonth().slice(0, 7) },
    headers: { "Sec-Fetch-Site": "cross-site" },
  });
  expect(response.status()).toBe(403);
});

test.describe("viewer", () => {
  test.use({ storageState: authFile("viewer") });

  test("reads the summary but can't have one written", async ({ page, request }) => {
    await page.goto("/insights");
    await expect(page.getByRole("heading", { name: "Groceries ran over this month." })).toBeVisible();
    await expect(page.getByRole("button", { name: /Summarize|Write it again/ })).toHaveCount(0);
    expect((await request.post("/api/insights/summary", { data: { month: thisMonth().slice(0, 7) } })).status()).toBe(403);
  });
});
