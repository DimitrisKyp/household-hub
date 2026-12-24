// "Forgot password": the answer after asking for a reset link, the same for any address.
import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test("asking for a reset link says it was sent and where to look for it", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill("nobody@example.com");
  await page.getByRole("button", { name: "Send reset link" }).click();

  const status = page.getByRole("status").filter({ hasText: "nobody@example.com" });
  await expect(status).toContainText("If there’s an account for");
  await expect(status).toContainText("Check your spam folder");
});
