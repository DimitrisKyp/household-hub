// Better Auth's HTTP endpoints, limited to the ones the app really uses over HTTP: the links in
// emails, and the return from Google. Everything else (sign-in, sign-up, password changes...) goes
// through the app's Server Actions, which call auth.api directly on the server and add the app's own
// attempt limits (lib/throttle.ts). Left open, /api/auth/sign-in/email etc. would let anyone skip those limits.
//
// An allowlist, not Better Auth's disabledPaths (a denylist): an endpoint added by a future
// version of Better Auth stays closed until it's added here on purpose.
import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";

const handler = toNextJsHandler(auth);

/** GET paths under /api/auth that may reach Better Auth. */
const ALLOWED_GET = [
  // The confirmation link in sign-up and sign-in emails.
  /^\/api\/auth\/verify-email$/,
  // The password reset link: checks the token, then sends the browser on to /reset-password.
  /^\/api\/auth\/reset-password\/[^/]+$/,
  // Where Google sends the browser back after "Continue with Google" (checks state and PKCE).
  /^\/api\/auth\/callback\/google$/,
];

const notFound = () => new Response("Not Found", { status: 404 });

export async function GET(request: Request) {
  const { pathname } = new URL(request.url);
  return ALLOWED_GET.some(pattern => pattern.test(pathname)) ? handler.GET(request) : notFound();
}

// No POST endpoint is used from the browser.
export async function POST() {
  return notFound();
}
