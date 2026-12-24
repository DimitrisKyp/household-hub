// Limits for the public forms: password guessing, and how often they send email. The attempts are
// counted in the database by lib/services/rate-limits.ts.
import "server-only";
import type { Translator } from "@/i18n/translate";

/** At most `max` attempts per `windowMs`. */
export type Limit = { max: number; windowMs: number };

/** Limits per form. */
export const LIMITS = {
  signInPerEmail: { max: 8, windowMs: 15 * 60_000 }, // failed sign-ins for one account
  signInPerIp: { max: 40, windowMs: 15 * 60_000 }, // failed sign-ins from one address (many accounts)
  signUpPerIp: { max: 10, windowMs: 60 * 60_000 },
  verifyRequestPerIp: { max: 10, windowMs: 60 * 60_000 }, // asking for new confirmation emails
  resetPerIp: { max: 10, windowMs: 15 * 60_000 }, // setting a new password from a link
  resetRequestPerIp: { max: 10, windowMs: 60 * 60_000 }, // asking for reset emails
  changePasswordPerUser: { max: 8, windowMs: 15 * 60_000 }, // wrong current password
} satisfies Record<string, Limit>;

/**
 * Runs `task` but always takes at least `ms`, so response time doesn't reveal whether an email
 * was actually sent (which would reveal whether an account exists).
 */
export async function withMinimumDuration<T>(ms: number, task: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    return await task();
  } finally {
    const remaining = ms - (Date.now() - start);
    if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
  }
}

/** The "wait N minutes" message. With t (the "auth" translations) it is in the visitor's language. */
export const tooManyMessage = (minutes: number, t?: Translator) =>
  t
    ? t("errors.tooMany", { count: minutes })
    : `Too many attempts. Please wait ${minutes} minute${minutes === 1 ? "" : "s"} and try again.`;
