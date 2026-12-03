// Authentication hardening: Better Auth's raw endpoints stay closed (so the app's attempt limits
// can't be skipped), the links in emails still work, no redirect leaves the site, and every page
// carries the security headers.
import { randomUUID } from "node:crypto";
import { PASSWORD } from "./env.mts";
import { expect, test } from "./fixtures.ts";
import { sql, USERS } from "./helpers/db.ts";

test("Better Auth's endpoints can't be called directly, so the app's limits can't be skipped", async ({ request }) => {
  const signIn = await request.post("/api/auth/sign-in/email", { data: { email: USERS.owner.email, password: "guess" } });
  expect(signIn.status()).toBe(404);
  expect(
    (await request.post("/api/auth/sign-up/email", { data: { email: "x@e2e.test", password: "password-123", name: "X" } })).status(),
  ).toBe(404);
  expect((await request.post("/api/auth/request-password-reset", { data: { email: USERS.owner.email } })).status()).toBe(404);
  expect((await request.get("/api/auth/get-session")).status()).toBe(404);
});

test("the password reset link in emails still works", async ({ request }) => {
  // What Better Auth stores when it emails a reset link.
  const token = randomUUID().replaceAll("-", "");
  await sql(
    `INSERT INTO verification (id, identifier, value, expires_at)
     SELECT $1, $2, id, now() + interval '1 hour' FROM "user" WHERE email = $3`,
    [randomUUID(), `reset-password:${token}`, USERS.owner.email],
  );
  const link = (value: string) => request.get(`/api/auth/reset-password/${value}?callbackURL=%2Freset-password`, { maxRedirects: 0 });

  const valid = await link(token);
  expect(valid.status()).toBe(302);
  expect(valid.headers().location).toContain(`/reset-password?token=${token}`);

  const invalid = await link("not-a-token");
  expect(invalid.headers().location).toContain("error=INVALID_TOKEN");
});

test("the email confirmation link still reaches Better Auth", async ({ request }) => {
  const response = await request.get("/api/auth/verify-email?token=not-a-token&callbackURL=%2Femail-verified", { maxRedirects: 0 });
  // Better Auth answers (here: the token is bad), not the route's 404.
  expect(response.status()).not.toBe(404);
});

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("signing in never redirects to another site", async ({ page }) => {
    // %09 is a tab: browsers drop it, which made "/\t/evil.com" mean "//evil.com".
    await page.goto("/sign-in?next=/%09/evil.example");
    await page.fill('input[name="email"]', USERS.owner.email);
    await page.fill('input[name="password"]', PASSWORD);
    await page.click('button[type="submit"]');
    // Without the fix the browser would head for evil.example instead.
    await page.waitForURL("/");
  });
});

test("pages carry the security headers", async ({ request }) => {
  const headers = (await request.get("/sign-in")).headers();
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["strict-transport-security"]).toBe("max-age=63072000");
});
