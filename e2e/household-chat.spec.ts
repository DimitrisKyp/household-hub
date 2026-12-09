// "Ask about your household", the AI chat on Insights. The "model" is the Gemini stand-in in
// e2e/ai-stub.mts: for most questions it calls find_expenses and budget_overview, then answers from
// their results; a question with "hello" in it is answered without looking anything up.
import { MARKET_STUB_URL } from "./env.mts";
import type { Page } from "@playwright/test";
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

/** The conversation's messages (questions and answers), not the lists of sources inside them. */
const messages = (page: Page) => page.getByRole("list", { name: "Conversation" }).locator(":scope > li");

const ANSWER = "I found 2 expenses, 740 in total; the largest is Big shop at 700. Your planned income is 0 a month.";

test("a question shows at once, and the answer streams in with what it's based on", async ({ page }) => {
  await page.goto("/insights");
  await expect(page.getByRole("heading", { name: "Ask about your household (AI)" })).toBeVisible();
  await expect(page.getByText(/sent to Google to answer it/)).toBeVisible();

  // Hold the request back, to see the question before the server has it.
  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  await page.route("/api/insights/chat", async route => {
    await held;
    await route.continue();
  });

  const conversation = page.getByRole("list", { name: "Conversation" });
  await page.getByRole("button", { name: "What were our biggest expenses last month?" }).click();
  await expect(messages(page).first()).toContainText("What were our biggest expenses last month?");
  await expect(conversation).toContainText("Sending…");
  release();

  await expect(page.getByRole("status").filter({ hasText: "The answer is ready." })).toHaveCount(1);
  const answer = messages(page).nth(1);
  await expect(answer).toContainText(ANSWER);
  await expect(conversation).not.toContainText("Sending…");
  const sources = answer.getByRole("list", { name: "Based on:" }).getByRole("listitem");
  await expect(sources).toHaveText(["✓ Expenses of any date (2 found)", "✓ Categories, limits, income and bills this month"]);
  expect(await turns()).toBe(1);
});

test("follow-up questions send the conversation; an answer that looked nothing up says so", async ({ page }) => {
  await page.goto("/insights");
  await page.getByRole("button", { name: "Are we over any category limits this month?" }).click();
  await expect(page.getByRole("status").filter({ hasText: "The answer is ready." })).toHaveCount(1);

  const sent = page.waitForRequest("/api/insights/chat");
  await page.getByLabel("Your question").fill("hello again");
  await page.getByLabel("Your question").press("Enter");
  expect((await sent).postDataJSON()).toEqual({
    messages: [
      { role: "user", text: "Are we over any category limits this month?" },
      { role: "assistant", text: ANSWER },
      { role: "user", text: "hello again" },
    ],
  });

  const answer = messages(page).nth(3);
  await expect(answer).toContainText("Hello! Ask me anything about your household's money.");
  await expect(answer).toContainText("This answer didn't look anything up in your data");
});

test("a question that fails stays, marked not sent, and can be tried again or removed", async ({ page }) => {
  await page.goto("/insights");
  await scriptGemini("quota");
  await page.getByLabel("Your question").fill("What did we spend most on?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();

  const conversation = page.getByRole("list", { name: "Conversation" });
  const failed = messages(page);
  await expect(failed).toHaveCount(1); // the answer that never came is gone
  await expect(failed.getByRole("alert")).toContainText("Not sent. The AI service is busy right now.");

  await failed.getByRole("button", { name: "Retry" }).click();
  await expect(messages(page)).toHaveCount(2);
  await expect(messages(page).nth(1)).toContainText(ANSWER);
  await expect(conversation.getByRole("alert")).toHaveCount(0);

  await scriptGemini("quota");
  await page.getByLabel("Your question").fill("And this one?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await conversation.getByRole("button", { name: "Remove" }).click();
  await expect(messages(page)).toHaveCount(2);
  await expect(page.getByLabel("Your question")).toBeFocused();
});

test("the daily limit stops more questions", async ({ page }) => {
  await sql(
    `INSERT INTO ai_chat_turn (household_id, model, steps, tool_calls, input_tokens, output_tokens)
     SELECT $1, 'gemini-3.5-flash-lite', 1, 0, 1, 1 FROM generate_series(1, 40)`,
    [householdId],
  );
  await page.goto("/insights");
  await page.getByLabel("Your question").fill("One more?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByRole("list", { name: "Conversation" }).getByRole("alert")).toContainText(
    "Your household has asked 40 questions today, the daily limit.",
  );
  await sql("DELETE FROM ai_chat_turn");
});

test("the request only comes from the app's own pages, and must be a question", async ({ request }) => {
  const question = { messages: [{ role: "user", text: "hello" }] };
  expect((await request.post("/api/insights/chat", { data: question, headers: { "Sec-Fetch-Site": "cross-site" } })).status()).toBe(403);
  expect((await request.post("/api/insights/chat", { data: { messages: [{ role: "assistant", text: "hi" }] } })).status()).toBe(400);
});

test.describe("viewer", () => {
  test.use({ storageState: authFile("viewer") });

  test("can ask too: it only reads what they can see", async ({ page }) => {
    await page.goto("/insights");
    await page.getByRole("button", { name: "How much have we spent this month, and on what?" }).click();
    await expect(messages(page).nth(1)).toContainText(ANSWER);
  });
});
