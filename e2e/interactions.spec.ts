// Interaction to Next Paint (INP) for the main actions, on the production build with a slow phone's
// CPU and a busy month of data. Each interaction's latency comes from the Event Timing
// API (input delay + processing + until the next paint). Printed as a table and attached to the
// report; fails if one goes over Google's "good" limit.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { today } from "./helpers/dates.ts";
import { resetHousehold, sql } from "./helpers/db.ts";

const GOOD_INP_MS = 200;
const EXPENSES = 300;
// The "slow phone": 4x slower than a machine that runs cpuBenchmark() in this many ms (a GitHub
// runner measured 60.5). CI runners differ by up to 2x in speed, so a fixed 4x slowdown passed on
// one and failed on the next with the same code; the slowdown is scaled to the machine instead, as
// Lighthouse does.
const REFERENCE_BENCHMARK_MS = 60;
const PHONE_SLOWDOWN = 4;

/** Median time (ms) of a fixed piece of JavaScript work, unthrottled: how fast this machine is. */
async function cpuBenchmark(page: Page) {
  return page.evaluate(() => {
    const runs: number[] = [];
    for (let r = 0; r < 5; r++) {
      const start = performance.now();
      for (let j = 0; j < 10; j++) {
        const items: { n: number; s: string }[] = [];
        for (let i = 0; i < 20000; i++) items.push({ n: (i * 7919) % 1000, s: "item " + i });
        items.sort((a, b) => a.n - b.n || a.s.localeCompare(b.s));
      }
      runs.push(performance.now() - start);
    }
    return runs.sort((a, b) => a - b)[2];
  });
}

test.beforeAll(async () => {
  const { householdId, categoryIds } = await resetHousehold();
  const categories = Object.values(categoryIds);
  await sql(
    `INSERT INTO expense (household_id, category_id, title, amount, spent_on)
     SELECT $1, ($2::uuid[])[1 + i % array_length($2::uuid[], 1)], 'Item ' || i, 5 + (i * 7) % 90, $3::date - (i % extract(day FROM $3::date)::int)
     FROM generate_series(1, $4) AS i`,
    [householdId, categories, today(), EXPENSES],
  );
});

/** Starts recording interactions; returns a function giving the slowest one since the last call. */
async function recordInteractions(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __events: Map<number, number> };
    w.__events = new Map();
    new PerformanceObserver(list => {
      for (const entry of list.getEntries() as (PerformanceEntry & { interactionId: number })[]) {
        if (!entry.interactionId) continue;
        w.__events.set(entry.interactionId, Math.max(w.__events.get(entry.interactionId) ?? 0, entry.duration));
      }
      // durationThreshold isn't in TypeScript's PerformanceObserverInit yet.
    }).observe({ type: "event", buffered: false, durationThreshold: 16 } as PerformanceObserverInit);
  });
  return async () => {
    await page.waitForTimeout(300); // let the observer receive the entries
    return page.evaluate(() => {
      const w = window as unknown as { __events: Map<number, number> };
      const worst = Math.max(0, ...w.__events.values());
      w.__events.clear();
      return worst;
    });
  };
}

test("main interactions respond quickly", async ({ page, context }, testInfo) => {
  test.setTimeout(180_000);
  const benchmarkMs = await cpuBenchmark(page);
  const rate = Math.min(12, Math.max(1, (PHONE_SLOWDOWN * REFERENCE_BENCHMARK_MS) / benchmarkMs));
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  const rows: { name: string; ms: number }[] = [];
  let take: () => Promise<number>;
  const measure = async (name: string, action: () => Promise<void>) => {
    await action();
    rows.push({ name, ms: await take() });
  };

  await page.goto("/", { waitUntil: "networkidle" });
  take = await recordInteractions(page);
  await measure("dashboard: type an amount", () => page.locator("#expense-amount").pressSequentially("42.50", { delay: 50 }));
  await measure("dashboard: type a description", () => page.locator("#expense-title").pressSequentially("Groceries", { delay: 50 }));
  await measure("dashboard: choose a category", async () => {
    await page.selectOption("#expense-category", { label: "Groceries" });
  });
  await measure("dashboard: add expense", async () => {
    await page.getByRole("button", { name: "Add expense" }).click();
    await expect(page.getByText("Groceries (€42.50) added.")).toBeVisible();
  });
  await measure("dashboard: open budget breakdown", async () => {
    await page.getByRole("button", { name: /View budget breakdown/ }).click();
    await expect(page.getByRole("dialog", { name: "Budget breakdown" })).toBeVisible();
  });
  await measure("dashboard: close budget breakdown", async () => {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Budget breakdown" })).toBeHidden();
  });

  await page.goto("/transactions", { waitUntil: "networkidle" });
  take = await recordInteractions(page);
  await measure("transactions: sort by amount", async () => {
    await page.getByRole("link", { name: /^Amount/ }).click();
    await expect(page).toHaveURL(/sort=amount/);
  });
  await measure("transactions: next page", async () => {
    await page.getByRole("link", { name: "Older →" }).click();
    await expect(page.getByText(/^Page 2 of/)).toBeVisible();
  });
  // The page from "next page" finishes loading first (its data and scripts): typing straight into
  // that measured the navigation's leftover work, not the field, which runs no script of its own.
  // On CI runners that swung between about 140 and 270 ms from run to run.
  await page.waitForLoadState("networkidle");
  await measure("transactions: type a search", () => page.locator("#filter-q").pressSequentially("Item 1", { delay: 50 }));

  await page.goto("/account", { waitUntil: "networkidle" });
  take = await recordInteractions(page);
  await measure("account: switch theme", async () => {
    await page.getByLabel("Light").check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });
  await measure("account: switch theme back", async () => {
    await page.getByLabel("Same as this device").check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "system");
  });

  await measure("navigate: account → insights", async () => {
    await page.getByRole("link", { name: "Insights", exact: true }).click();
    await expect(page).toHaveURL(/\/insights/);
  });

  const table = rows.map(row => `${row.name.padEnd(38)} ${String(Math.round(row.ms)).padStart(5)} ms`).join("\n");
  const cpu = `CPU benchmark ${benchmarkMs.toFixed(1)} ms, slowed ${rate.toFixed(1)}x`;
  console.log(`Interaction latency (${cpu}; worst event per step):\n${table}`);
  await testInfo.attach("interactions.txt", { body: `${cpu}\n${table}`, contentType: "text/plain" });
  for (const row of rows) expect.soft(row.ms, row.name).toBeLessThanOrEqual(GOOD_INP_MS);
});
