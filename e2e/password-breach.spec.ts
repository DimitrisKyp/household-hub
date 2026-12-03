// New passwords found in data breaches are refused (lib/breached-passwords.ts). The app asks the
// stand-in Pwned Passwords API in e2e/market-stub.mts, which knows "password123" as breached.
import { expect, test } from "./fixtures.ts";
import { MARKET_STUB_URL } from "./env.mts";
import { sql } from "./helpers/db.ts";

test.use({ storageState: { cookies: [], origins: [] } });

const EMAIL = "breach-check@example.com";
const setStub = (mode: "ok" | "fail") => fetch(`${MARKET_STUB_URL}/__mode/${mode}`, { method: "POST" });

test.beforeEach(() => sql(`DELETE FROM "user" WHERE email = $1`, [EMAIL]));
test.afterEach(async () => {
  await setStub("ok");
  await sql(
    `DELETE FROM household WHERE id IN (SELECT household_id FROM household_member m JOIN "user" u ON u.id = m.user_id WHERE u.email = $1)`,
    [EMAIL],
  );
  await sql(`DELETE FROM "user" WHERE email = $1`, [EMAIL]);
});

async function signUp(page: import("@playwright/test").Page, password: string) {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Breach Check");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByLabel("Household name").fill("Breach Home");
  await page.getByRole("button", { name: "Create account" }).click();
}

test("a password from a data breach is refused at sign-up", async ({ page }) => {
  await signUp(page, "password123");
  await expect(page.getByText("This password has appeared in a data breach")).toBeVisible();
  expect((await sql(`SELECT 1 FROM "user" WHERE email = $1`, [EMAIL])).rows).toHaveLength(0);
});

test("if the breach service is down, sign-up still works", async ({ page }) => {
  await setStub("fail");
  await signUp(page, "password123");
  await expect(page).toHaveURL(/\/check-email/);
  expect((await sql(`SELECT 1 FROM "user" WHERE email = $1`, [EMAIL])).rows).toHaveLength(1);
});
