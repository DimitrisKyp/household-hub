// Core Web Vitals on the production build, per page, on a cold first visit with a slow phone's CPU
// (4x slower) and a "slow 4G" network, like Lighthouse's mobile run. Printed as a table and attached
// to the report; fails if a page goes over Google's "good" limits.
import type { CDPSession } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { resetHousehold } from "./helpers/db.ts";

const PAGES = ["/", "/budget", "/transactions", "/insights", "/goals", "/reminders", "/members", "/account"];
// Google's "good" thresholds.
const GOOD = { LCP: 2500, CLS: 0.1 };

async function throttle(cdp: CDPSession) {
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
}

test.beforeAll(async () => {
  await resetHousehold();
});

test("Core Web Vitals per page stay good", async ({ browser }, testInfo) => {
  test.setTimeout(240_000);
  const rows = [];
  for (const path of PAGES) {
    const context = await browser.newContext({ storageState: "e2e/.auth/owner.json" });
    const page = await context.newPage();
    await throttle(await context.newCDPSession(page));
    await page.addInitScript(() => {
      const w = window as unknown as { __vitals: { lcp: number; cls: number; lcpElement: string } };
      w.__vitals = { lcp: 0, cls: 0, lcpElement: "" };
      new PerformanceObserver(list => {
        for (const entry of list.getEntries() as (PerformanceEntry & { element?: Element })[]) {
          w.__vitals.lcp = entry.startTime;
          const el = entry.element;
          w.__vitals.lcpElement = el
            ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""} "${(el.textContent ?? "").trim().slice(0, 40)}"`
            : "";
        }
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver(list => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
          if (!entry.hadRecentInput) w.__vitals.cls += entry.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto(path, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    const result = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0;
      return {
        ...(window as unknown as { __vitals: { lcp: number; cls: number; lcpElement: string } }).__vitals,
        ttfb: nav.responseStart,
        fcp,
      };
    });
    rows.push({ path, ...result });
    await context.close();
  }

  const table = [
    "page             TTFB    FCP    LCP    CLS  LCP element",
    ...rows.map(
      row =>
        `${row.path.padEnd(14)} ${String(Math.round(row.ttfb)).padStart(6)} ${String(Math.round(row.fcp)).padStart(6)} ${String(Math.round(row.lcp)).padStart(6)} ${row.cls.toFixed(3).padStart(6)}  ${row.lcpElement}`,
    ),
  ].join("\n");
  console.log(`Core Web Vitals (ms; 4x CPU, slow 4G, cold):\n${table}`);
  await testInfo.attach("web-vitals.txt", { body: table, contentType: "text/plain" });
  for (const row of rows) {
    expect.soft(row.lcp, `${row.path} LCP`).toBeLessThanOrEqual(GOOD.LCP);
    expect.soft(row.cls, `${row.path} CLS`).toBeLessThanOrEqual(GOOD.CLS);
  }
});
