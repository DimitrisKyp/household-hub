// Profile photos: upload one on the Account page, see it in the top bar, who may load it, remove it.
import { BASE_URL } from "./env.mts";
import { authFile, expect, test } from "./fixtures.ts";
import { resetHousehold, sql } from "./helpers/db.ts";

// A 1×1 PNG: any picture the browser can open will do, it's cropped and resized before upload.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test.describe.configure({ mode: "serial" });
// The test accounts are shared with the other spec files: no photo is left behind.
test.beforeAll(async () => {
  await resetHousehold();
  await sql("DELETE FROM user_avatar");
});
test.afterAll(async () => {
  await sql("DELETE FROM user_avatar");
});

let photoPath = "";

test("upload a photo, see it in the top bar, then remove it", async ({ page }) => {
  await page.goto("/account");
  await expect(page.getByRole("img", { name: "No profile photo yet: your initials are shown" })).toBeVisible();

  // Something the browser can't open as a picture never reaches the server.
  await page.getByLabel("Choose a photo").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.getByText("That picture couldn't be opened. Choose a JPEG, PNG or WebP.")).toBeVisible();

  await page.getByLabel("Choose a photo").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByText("Photo saved.")).toBeVisible();
  await expect(page.getByRole("img", { name: "Your profile photo" })).toBeVisible();
  const topBarPhoto = page.getByRole("banner").getByRole("img", { name: "Test Owner" });
  await expect(topBarPhoto).toHaveAttribute("src", /^\/api\/avatar\/.+\?v=\d+$/);
  photoPath = (await topBarPhoto.getAttribute("src"))!;

  // Stored as the 256×256 JPEG the browser made, not the file that was picked.
  const { rows } = await sql<{ content_type: string; size: number }>("SELECT content_type, length(data) AS size FROM user_avatar");
  expect(rows).toHaveLength(1);
  expect(rows[0].content_type).toBe("image/jpeg");

  const response = await page.request.get(photoPath);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/jpeg");
  expect(response.headers()["cache-control"]).toContain("private");
});

test.describe("who can load it", () => {
  test.use({ storageState: authFile("viewer") });

  test("someone in the same household can; a signed-out visitor can't", async ({ page }) => {
    expect((await page.request.get(photoPath)).status()).toBe(200);
    // A plain fetch, with no cookies at all.
    expect((await fetch(new URL(photoPath, BASE_URL))).status).toBe(401);
    // No photo and "not yours to see" answer the same.
    expect((await page.request.get("/api/avatar/nobody")).status()).toBe(404);
  });
});

test("remove the photo", async ({ page }) => {
  await page.goto("/account");
  await page.getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByText("Photo removed.")).toBeVisible();
  await expect(page.getByRole("img", { name: "No profile photo yet: your initials are shown" })).toBeVisible();
  expect((await sql("SELECT 1 FROM user_avatar")).rows).toHaveLength(0);
  expect((await page.request.get(photoPath)).status()).toBe(404);
});
