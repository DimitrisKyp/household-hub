// Helpers for "where should the user go next?" values that come from the URL or a form.

// Any origin of our own would do: it only anchors relative paths while they're resolved.
const BASE = "http://this-site.invalid";

/**
 * Only allow paths on this site; anything else becomes "/". Resolved with the same URL parser
 * browsers use, so the check and the browser can't disagree: browsers drop tabs and newlines and
 * read "\" as "/", which turns "/\t/evil.com" or "/\evil.com" into "//evil.com", another site.
 * Returns the normalized path, so what's checked is exactly what's sent.
 */
export function safeRedirectPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return "/";
  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return "/";
  }
  return url.origin === BASE ? `${url.pathname}${url.search}${url.hash}` : "/";
}

/** Where the email-confirmation link lands after Better Auth verifies it. */
export function verificationCallbackPath(next: unknown = "/") {
  const path = safeRedirectPath(next);
  return path === "/" ? "/email-verified" : `/email-verified?next=${encodeURIComponent(path)}`;
}

/** The "check your inbox" page for an email address. */
export function checkEmailPath(email: string, reason?: string | null) {
  const params = new URLSearchParams({ email });
  if (reason) params.set("reason", reason);
  return `/check-email?${params}`;
}
