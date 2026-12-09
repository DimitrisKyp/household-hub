// The AI assistant, opened with "Ask AI" on every page. The "model" is the Gemini stand-in in
// e2e/ai-stub.mts: most questions make it call find_expenses and budget_overview and answer from
// their results; "invite" and "this page" make it read the app guide; "hello" looks nothing up.
import type { Page } from "@playwright/test";
import { MARKET_STUB_URL } from "./env.mts";
import { authFile, expect, test } from "./fixtures.ts";
import { monthStart, today } from "./helpers/dates.ts";
import { resetHousehold, sql } from "./helpers/db.ts";

test.describe.configure({ mode: "serial" });

let householdId = "";

test.beforeAll(async () => {
  const { householdId: id, categoryIds } = await resetHousehold();
  householdId = id;
  const insert = (category: string, title: string, amount: number) =>
    sql("INSERT INTO expense (household_id, category_id, title, amount, spent_on) VALUES ($1, $2, $3, $4, $5)", [
      householdId,
      category,
      title,
      amount,
      monthStart(today(), 0),
    ]);
  await insert(categoryIds.Groceries, "Big shop", 700);
  await insert(categoryIds.Transport, "Bus pass", 40);
});

/** How the stand-in answers the next Gemini requests (GeminiScript in e2e/ai-stub.mts). */
const scriptGemini = (...steps: string[]) => fetch(`${MARKET_STUB_URL}/__gemini/${steps.join(",")}`, { method: "POST" });
const turns = async () => Number((await sql<{ n: string }>("SELECT count(*) AS n FROM ai_chat_turn")).rows[0].n);

const launcher = (page: Page) => page.getByRole("button", { name: "Open the AI assistant" });
const assistant = (page: Page) => page.getByRole("dialog", { name: "AI assistant" });
/** The conversation's messages (questions and answers), not the lists of sources inside them. */
const messages = (page: Page) => assistant(page).getByRole("list", { name: "Conversation" }).locator(":scope > li");
async function open(page: Page) {
  await launcher(page).click();
  await expect(assistant(page)).toBeVisible();
}
const ask = async (page: Page, question: string) => {
  await assistant(page).getByLabel("Your question").fill(question);
  await assistant(page).getByRole("button", { name: "Ask", exact: true }).click();
};

const ANSWER = "I found 2 expenses, 740 in total; the largest is Big shop at 700. Your planned income is 0 a month.";

test("opens from any page; a question shows at once and the answer streams in with its sources", async ({ page }) => {
  await page.goto("/");
  await open(page);
  await expect(assistant(page).getByLabel("Your question")).toBeFocused();
  await expect(assistant(page)).toContainText("sent to Google to answer it");

  // Hold the request back, to see the question before the server has it.
  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  await page.route("/api/assistant", async route => {
    await held;
    await route.continue();
  });
  await assistant(page).getByRole("button", { name: "How much have we spent this month, and on what?" }).click();
  await expect(messages(page).first()).toContainText("How much have we spent this month, and on what?");
  await expect(assistant(page)).toContainText("Sending…");
  release();

  await expect(page.getByRole("status").filter({ hasText: "The answer is ready." })).toHaveCount(1);
  await expect(messages(page).nth(1)).toContainText(ANSWER);
  await expect(assistant(page)).not.toContainText("Sending…");
  await expect(messages(page).nth(1).getByRole("list", { name: "Based on:" }).getByRole("listitem")).toHaveText([
    "✓ Expenses of any date (2 found)",
    "✓ Categories, limits, income and bills this month",
  ]);
  expect(await turns()).toBe(1);

  // Escape closes it and gives the focus back to the button.
  await page.keyboard.press("Escape");
  await expect(assistant(page)).toBeHidden();
  await expect(launcher(page)).toBeFocused();
});

test("the conversation carries on from page to page, and knows which page it's asked on", async ({ page }) => {
  await page.goto("/");
  await open(page);
  await ask(page, "hello");
  await expect(messages(page).nth(1)).toContainText("Hello! Ask me anything about your household's money.");
  await expect(messages(page).nth(1)).toContainText("didn't look anything up");
  await page.keyboard.press("Escape");

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Spending" }).click();
  await expect(page).toHaveURL(/\/categories$/);
  await open(page);
  await expect(messages(page)).toHaveCount(2);

  const sent = page.waitForRequest("/api/assistant");
  await assistant(page).getByRole("button", { name: "New conversation" }).click();
  await expect(messages(page)).toHaveCount(0);
  await assistant(page).getByRole("button", { name: "What can I do on this page?" }).click();
  expect((await sent).postDataJSON()).toEqual({ messages: [{ role: "user", text: "What can I do on this page?" }], page: "/categories" });
  const answer = messages(page).nth(1);
  await expect(answer).toContainText('The categories guide (you\'re owner) says: "Spending" (the categories page)');
  await expect(answer.getByRole("list", { name: "Based on:" })).toHaveText("✓ App guide: Spending");
});

test("answers how to do things in the app from its guide", async ({ page }) => {
  await page.goto("/transactions");
  await open(page);
  await assistant(page).getByRole("button", { name: "How do I invite someone to our household?" }).click();
  await expect(messages(page).nth(1)).toContainText("The members guide (you're owner) says:");
  await expect(messages(page).nth(1).getByRole("list", { name: "Based on:" })).toHaveText("✓ App guide: Members");
});

test("a question that fails stays, marked not sent, and can be tried again or removed", async ({ page }) => {
  await page.goto("/");
  await open(page);
  await scriptGemini("quota");
  await ask(page, "What did we spend most on?");
  await expect(messages(page)).toHaveCount(1); // the answer that never came is gone
  await expect(messages(page).getByRole("alert")).toContainText("Not sent. The AI service is busy right now.");

  await messages(page).getByRole("button", { name: "Retry" }).click();
  await expect(messages(page)).toHaveCount(2);
  await expect(messages(page).nth(1)).toContainText(ANSWER);

  await scriptGemini("quota");
  await ask(page, "And this one?");
  await messages(page).getByRole("button", { name: "Remove" }).click();
  await expect(messages(page)).toHaveCount(2);
  await expect(assistant(page).getByLabel("Your question")).toBeFocused();
});

test("the daily limit stops more questions", async ({ page }) => {
  await sql(
    `INSERT INTO ai_chat_turn (household_id, model, steps, tool_calls, input_tokens, output_tokens)
     SELECT $1, 'gemini-3.5-flash-lite', 1, 0, 1, 1 FROM generate_series(1, 40)`,
    [householdId],
  );
  await page.goto("/");
  await open(page);
  await ask(page, "One more?");
  await expect(messages(page).getByRole("alert")).toContainText("Your household has asked 40 questions today, the daily limit.");
  await sql("DELETE FROM ai_chat_turn");
});

test("the request only comes from the app's own pages, and must be a question", async ({ request }) => {
  const question = { messages: [{ role: "user", text: "hello" }] };
  expect((await request.post("/api/assistant", { data: question, headers: { "Sec-Fetch-Site": "cross-site" } })).status()).toBe(403);
  expect((await request.post("/api/assistant", { data: { messages: [{ role: "assistant", text: "hi" }] } })).status()).toBe(400);
});

test.describe("viewer", () => {
  test.use({ storageState: authFile("viewer") });

  test("can ask too: it only reads what they can see", async ({ page }) => {
    await page.goto("/goals");
    await open(page);
    await assistant(page).getByRole("button", { name: "How do I invite someone to our household?" }).click();
    await expect(messages(page).nth(1)).toContainText("(you're viewer)");
  });
});
