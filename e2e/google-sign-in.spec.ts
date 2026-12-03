// "Continue with Google" (lib/auth.ts, actions/auth.ts). The test server has made-up Google keys
// (playwright.config.ts), so the tests check our side of the exchange: the button, the request sent
// to Google (state, PKCE, where to come back), and that a forged return is refused. The real round
// trip needs real keys: README, "Sign in with Google".
import { BASE_URL } from "./env.mts";
import { expect, test } from "./fixtures.ts";

test.use({ storageState: { cookies: [], origins: [] } });

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";

test("sign-in and sign-up offer Google", async ({ page }) => {
  for (const path of ["/sign-in", "/sign-up"]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  }
});

test("sends you to Google with a state and PKCE, to come back to this site", async ({ page }) => {
  let sentTo: URL | null = null;
  await page.route(`${GOOGLE_AUTH}**`, route => {
    sentTo = new URL(route.request().url());
    return route.fulfill({ contentType: "text/html", body: "<title>Google</title><p>Choose an account</p>" });
  });
  await page.goto("/sign-in?next=/budget");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(page.getByText("Choose an account")).toBeVisible();

  const params = sentTo!.searchParams;
  expect(params.get("client_id")).toBe("e2e-google-client-id");
  expect(params.get("redirect_uri")).toBe(`${BASE_URL}/api/auth/callback/google`);
  expect(params.get("response_type")).toBe("code");
  expect(params.get("scope")?.split(" ")).toEqual(expect.arrayContaining(["openid", "email", "profile"]));
  expect(params.get("prompt")).toBe("select_account");
  expect(params.get("code_challenge_method")).toBe("S256");
  expect(params.get("code_challenge")).toMatch(/^[\w-]{43}$/);
  expect(params.get("state")).toMatch(/^[\w-]{20,}$/);
});

test("a return from Google that this browser didn't start is refused", async ({ page }) => {
  await page.goto("/api/auth/callback/google?code=stolen-code&state=forged-state");
  await expect(page).toHaveURL(/\/sign-in\?error=/);
  await expect(page.locator("main").getByRole("alert")).toHaveText("Signing in with Google didn’t work. Please try again.");
});

test("explains when the email's existing account isn't confirmed yet", async ({ page }) => {
  await page.goto("/sign-in?error=account_not_linked");
  await expect(page.locator("main").getByRole("alert")).toContainText("already has an account that isn’t confirmed yet");
});
