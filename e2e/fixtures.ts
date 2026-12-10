// The `test` used by every spec: like Playwright's, but a test also fails if the page throws
// an uncaught JavaScript error. Tests run signed in as the owner unless they choose another role.
import { test as base, expect, type Page } from "@playwright/test";
import type { Role } from "./helpers/db.ts";

/** Saved session for "owner" | "editor" | "viewer" (written by auth.setup.ts). */
export const authFile = (role: Role) => `e2e/.auth/${role}.json`;

export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await use(page);
    expect(errors, "uncaught errors in the page").toEqual([]);
  },
});

export { expect };

/** Confirms the "Are you sure?" dialog (ui/ConfirmProvider) that a delete or remove button opened. */
export async function confirmDialog(page: Page) {
  // The one with a confirm button: another dialog (e.g. the breakdown drawer) may be open below it.
  const dialog = page.locator("dialog[open]:has(button[data-confirm])");
  await expect(dialog).toBeVisible();
  await dialog.locator("button[data-confirm]").click();
  await expect(dialog).toBeHidden();
}
