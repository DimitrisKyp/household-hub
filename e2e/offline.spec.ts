import type { Page } from "@playwright/test";
import { PASSWORD } from "./env.mts";
import { expect, test } from "./fixtures.ts";
import { resetHousehold, USERS } from "./helpers/db.ts";

// Without a connection the app opens from the copies its service worker (public/sw.js) saved: view
// only, with a bar that says so.
test.use({ serviceWorkers: "allow" });
test.setTimeout(120_000);

const PAGES = ["/", "/budget", "/categories", "/transactions", "/insights", "/goals", "/reminders", "/members", "/account"];
const offlineBar = (page: Page) => page.locator("[data-offline-bar]");

/** The pages saved on this device that contain `text`. */
const savedPages = (page: Page, text = "") =>
  page.evaluate(async wanted => {
    if (!(await caches.has("household-private-v1"))) return [];
    const cache = await caches.open("household-private-v1");
    const found = await Promise.all(
      (await cache.keys()).map(async request => {
        const response = await cache.match(request, { ignoreVary: true });
        const matches = response?.headers.has("x-saved-at") && (await response.text()).includes(wanted);
        return matches ? [new URL(request.url).pathname] : [];
      }),
    );
    return found.flat().sort();
  }, text);

const allSaved = (page: Page) => expect.poll(() => savedPages(page), { timeout: 45_000 }).toEqual([...PAGES].sort());

test.beforeEach(async () => {
  await resetHousehold();
});

test("opens offline with the last data, view only, and returns to the live page", async ({ page, context }) => {
  await page.goto("/");
  await allSaved(page);

  // A change made online reaches the saved copies, also of pages that weren't opened.
  await page.fill("#expense-title", "Saved for later");
  await page.fill("#expense-amount", "12.40");
  await page.selectOption("#expense-category", { label: "Transport" });
  await page.getByRole("button", { name: "Add expense" }).click();
  await expect.poll(() => savedPages(page, "Saved for later"), { timeout: 45_000 }).toEqual(expect.arrayContaining(["/", "/transactions"]));
  await expect(offlineBar(page)).toBeEmpty();

  await context.setOffline(true);
  // Like opening the app from the home screen: a new page, straight from the saved copy.
  const reopened = await context.newPage();
  const errors: string[] = [];
  reopened.on("pageerror", error => errors.push(error.message));
  await reopened.goto("/");
  await expect(offlineBar(reopened)).toContainText("Showing what was saved on");
  await expect(reopened.getByRole("list", { name: "Recent expenses" }).getByText("Saved for later")).toBeVisible();

  // Every page opens from the menu.
  for (const [name, path] of [
    ["Transactions", "/transactions"],
    ["Goals", "/goals"],
    ["Finances", "/budget"],
  ]) {
    await reopened.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
    await expect(reopened).toHaveURL(new RegExp(`${path}$`));
    await expect(offlineBar(reopened)).toContainText("You're offline.");
    await expect(reopened.locator("main")).toBeVisible();
  }

  // A filtered view isn't saved: the page itself shows instead.
  await reopened.goto("/transactions?q=nothing");
  await expect(reopened).toHaveURL(/\/transactions$/);
  await expect(reopened.getByText("Saved for later").first()).toBeVisible();

  // Nothing can be changed.
  await reopened.goto("/");
  await expect(offlineBar(reopened)).toContainText("You're offline.");
  await reopened.fill("#expense-title", "Not saved");
  await reopened.fill("#expense-amount", "1");
  await reopened.getByRole("button", { name: "Add expense" }).click();
  await expect(offlineBar(reopened)).toContainText("nothing was changed");

  // A page that was never saved says so.
  await reopened.goto("/privacy");
  await expect(reopened.getByRole("heading", { name: "You're offline" })).toBeVisible();

  await reopened.goto("/");
  await expect(offlineBar(reopened)).toContainText("You're offline.");
  await context.setOffline(false);
  await expect(reopened.locator("html[data-saved-at]")).toHaveCount(0, { timeout: 20_000 });
  await expect(offlineBar(reopened)).toBeEmpty();
  await expect(reopened.getByText("Not saved")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("losing the connection on an open page turns it view only until it's back", async ({ page, context }) => {
  await page.goto("/account");
  await context.setOffline(true);
  await expect(offlineBar(page)).toContainText("View only, until you're connected again.");
  // The theme is saved by picking it, without a button: the choice stays as it was.
  const theme = (await page.locator("html").getAttribute("data-theme")) ?? "";
  const other = page.locator(`input[name="theme"]:not([value="${theme}"])`).first();
  await other.click();
  await expect(offlineBar(page)).toContainText("nothing was changed");
  await expect(other).not.toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await context.setOffline(false);
  await expect(offlineBar(page)).toBeEmpty();
});

test.describe("signing out", () => {
  // Its own sign-in: signing out would end the session the other tests share.
  test.use({ storageState: { cookies: [], origins: [] } });

  test("deletes the saved pages from the device", async ({ page, context }) => {
    await page.goto("/sign-in");
    await page.fill('input[name="email"]', USERS.owner.email);
    await page.fill('input[name="password"]', PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL("/");
    await allSaved(page);

    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.waitForURL(/\/sign-in/);
    await expect.poll(() => savedPages(page)).toEqual([]);
    // Past the save that follows every change (signing out is one too): nothing comes back.
    await page.waitForTimeout(4_000);
    expect(await savedPages(page)).toEqual([]);

    await context.setOffline(true);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  });
});
