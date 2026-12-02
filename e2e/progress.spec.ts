import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { resetHousehold } from "./helpers/db.ts";

// The progress bar at the top (components/ProgressBar.tsx): on for as long as the user waits, not
// just until the address changes. Requests are slowed down on purpose, so the wait is long enough
// to see (the bar only fades in after 150 ms).

test.beforeAll(async () => {
  await resetHousehold();
});

const SLOW_MS = 1500;

/** Holds back the page data of client-side navigations (RSC requests) or Server Action calls. */
async function slowDown(page: Page, what: "navigation" | "action") {
  await page.route("**/*", async route => {
    const request = route.request();
    // allHeaders(): headers() leaves some out. Navigations ask for page data with an RSC header and
    // an _rsc= query; Server Actions are POSTs with a Next-Action header.
    const headers = await request.allHeaders();
    const isAction = Boolean(headers["next-action"]);
    const isNavigation = !isAction && (Boolean(headers.rsc) || request.url().includes("_rsc="));
    if (what === "action" ? isAction : isNavigation) await new Promise(resolve => setTimeout(resolve, SLOW_MS));
    await route.continue();
  });
}

const bar = (page: Page) => page.locator(".progress-bar");

/**
 * Waits until React has taken over the page. Before that a link is a plain <a> (a full page load)
 * and a form posts like any HTML form: both work, but nothing on the page can show progress yet.
 */
const hydrated = (page: Page) => page.waitForLoadState("networkidle");

test("stays on while a page loads after a menu click, until the page is there", async ({ page }) => {
  await page.goto("/");
  await hydrated(page);
  await expect(bar(page)).toHaveAttribute("data-active", "false");
  await slowDown(page, "navigation");

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Finances" }).click();
  // The address and the skeleton change at once; the bar must outlast them.
  await expect(page).toHaveURL(/\/budget$/);
  await expect(bar(page)).toHaveAttribute("data-active", "true");
  await expect(bar(page)).toBeVisible();

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(bar(page)).toHaveAttribute("data-active", "false");
});

test("stays on while a form is saved, and the button is busy", async ({ page }) => {
  await page.goto("/reminders");
  await hydrated(page);
  await slowDown(page, "action");

  await page.fill("#task-title", "Check the smoke alarm");
  // Its label reads "Saving…" while it's busy, so it's found by either name.
  const add = page.getByRole("button", { name: /^(Add task|Saving…)$/ });
  await add.click();
  await expect(add).toHaveAttribute("aria-busy", "true");
  await expect(add).toBeDisabled();
  await expect(bar(page)).toHaveAttribute("data-active", "true");

  await expect(page.getByText('Added "Check the smoke alarm".')).toBeVisible();
  await expect(add).not.toHaveAttribute("aria-busy");
  await expect(bar(page)).toHaveAttribute("data-active", "false");
});
