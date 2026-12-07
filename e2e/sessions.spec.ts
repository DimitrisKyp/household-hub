// "Signed-in devices" on the Account page: the owner sees where they're signed in, signs out
// another device, and can't sign out someone else's by changing the form.
import { randomBytes } from "node:crypto";
import { expect, test } from "./fixtures.ts";
import { sql, USERS } from "./helpers/db.ts";

test.describe.configure({ mode: "serial" });

const FIREFOX_LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";
const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

/** A session row like Better Auth writes at sign-in; returns its id. */
async function addSession(email: string, userAgent: string) {
  const id = randomBytes(16).toString("hex");
  await sql(
    `INSERT INTO session (id, token, user_id, user_agent, ip_address, expires_at)
     SELECT $1, $2, id, $3, '203.0.113.7', now() + interval '30 days' FROM "user" WHERE email = $4`,
    [id, randomBytes(24).toString("hex"), userAgent, email],
  );
  return id;
}

const exists = async (id: string) => (await sql(`SELECT 1 FROM session WHERE id = $1`, [id])).rows.length === 1;

let firefox: string;
let iphone: string;
let editorSession: string;
test.beforeAll(async () => {
  firefox = await addSession(USERS.owner.email, FIREFOX_LINUX);
  iphone = await addSession(USERS.owner.email, SAFARI_IPHONE);
  editorSession = await addSession(USERS.editor.email, FIREFOX_LINUX);
});

test("lists where you're signed in, and signs out another device", async ({ page }) => {
  await page.goto("/account");
  await page.getByText(/^Show the (device|\d+ devices) you're signed in on$/).click();
  const devices = page.getByRole("list", { name: "Signed-in devices" });
  await expect(devices.getByRole("listitem").filter({ hasText: "This device" })).toHaveCount(1);
  await expect(devices).toContainText("Firefox on Linux");
  await expect(devices).toContainText("Safari on iOS");
  await expect(devices).toContainText("203.0.113.7");
  // The test server's own address ("::") means nothing to anyone: not shown.
  await expect(devices.getByRole("listitem").filter({ hasText: "This device" })).not.toContainText("::");
  // Only ids reach the page: never a session token.
  const { rows } = await sql<{ token: string }>(`SELECT token FROM session WHERE id = $1`, [firefox]);
  expect(await page.content()).not.toContain(rows[0].token);

  await devices.getByRole("button", { name: "Sign out Firefox on Linux" }).click();
  await expect(devices).not.toContainText("Firefox on Linux");
  expect(await exists(firefox)).toBe(false);
});

test("can't sign out someone else's session by changing the form", async ({ page }) => {
  await page.goto("/account");
  await page.getByText(/^Show the (device|\d+ devices) you're signed in on$/).click();
  const iphoneRow = page.getByRole("listitem").filter({ hasText: "Safari on iOS" });
  // What an attacker could do: put another user's session id in the hidden field.
  await iphoneRow.locator('input[name="sessionId"]').evaluate((input, id) => ((input as HTMLInputElement).value = id), editorSession);
  await iphoneRow.getByRole("button", { name: /^Sign out/ }).click();
  await expect(iphoneRow.getByRole("alert")).toHaveText("That device is already signed out.");
  expect(await exists(editorSession)).toBe(true);
  expect(await exists(iphone)).toBe(true);
});

test("signs out every other device, keeping this one", async ({ page }) => {
  await page.goto("/account");
  await page.getByText(/^Show the (device|\d+ devices) you're signed in on$/).click();
  await page.getByRole("button", { name: /^Sign out (the other device|all \d+ other devices)$/ }).click();
  await expect(page.getByText(/^Signed out \d+ other devices?\.$/)).toBeVisible();
  await expect(page.getByText("You're only signed in here.")).toBeVisible();
  expect(await exists(iphone)).toBe(false);
  // Still signed in here, and the editor's session wasn't touched.
  await page.reload();
  await page.getByText("Show the device you're signed in on").click();
  await expect(page.getByText("This device", { exact: true })).toBeVisible();
  expect(await exists(editorSession)).toBe(true);
});
