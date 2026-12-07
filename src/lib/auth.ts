// Better Auth configuration: email + password accounts stored in our own Postgres, and "Continue
// with Google" when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set (README, "Sign in with Google").
// Server-only: holds the database connection and the auth secret.
import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { account, session, user, verification } from "@/db/schema";
import { sendAccountExistsEmail, sendPasswordChangedEmail, sendPasswordResetEmail, sendVerificationEmail, siteUrl } from "@/lib/email";

const google =
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? {
        clientId: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        // Always let them choose which Google account, instead of silently using the last one.
        prompt: "select_account" as const,
      }
    : null;

/** Whether "Continue with Google" is available (its keys are set). */
export const googleSignInEnabled = google !== null;

export const auth = betterAuth({
  // Reads BETTER_AUTH_SECRET and BETTER_AUTH_URL from the environment.
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user, session, account, verification },
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    // No session until the email is confirmed. Also makes sign-up hide whether an email is
    // already registered (it returns a fake user instead of an error).
    requireEmailVerification: true,
    // Tell the real owner of an email that someone tried to sign up with it.
    onExistingUserSignUp: async ({ user: existing }) => {
      await sendAccountExistsEmail({ to: existing.email, name: existing.name, url: siteUrl("/sign-in") });
    },

    // Forgot password: emails a single-use link, valid for 1 hour.
    sendResetPassword: async ({ user: recipient, url }) => {
      await sendPasswordResetEmail({ to: recipient.email, name: recipient.name, url });
    },
    resetPasswordTokenExpiresIn: 60 * 60,
    // A reset signs out every device, in case someone else had access.
    revokeSessionsOnPasswordReset: true,
    onPasswordReset: async ({ user: resetUser }) => {
      try {
        // The reset link reached their inbox, which proves they own the address.
        if (!resetUser.emailVerified) {
          await db.update(user).set({ emailVerified: true, updatedAt: new Date() }).where(eq(user.id, resetUser.id));
        }
        await sendPasswordChangedEmail({ to: resetUser.email, name: resetUser.name, url: siteUrl("/forgot-password") });
      } catch (error) {
        // The password is already changed; don't report the reset as failed.
        console.error("After-reset steps failed", error);
      }
    },
  },
  emailVerification: {
    sendVerificationEmail: async ({ user: recipient, url }) => {
      await sendVerificationEmail({ to: recipient.email, name: recipient.name, url });
    },
    sendOnSignUp: true,
    // Signing in before confirming sends a fresh link.
    sendOnSignIn: true,
    // Clicking the link logs the user in.
    autoSignInAfterVerification: true,
    expiresIn: 60 * 60 * 24, // links work for 24 hours
  },
  socialProviders: google ? { google } : {},
  // Where Better Auth sends the browser when something fails before it knows where to (e.g. a
  // Google callback whose state doesn't match): the sign-in page shows ?error=<code>. Its own
  // /api/auth/error page is closed (app/api/auth/[...all]/route.ts).
  onAPIError: { errorURL: "/sign-in" },
  account: {
    accountLinking: {
      enabled: true,
      // Google has checked that the address is theirs, so signing in with Google using the email of
      // an existing account signs in to that account (it can then use either way). Only accounts
      // whose email is already confirmed are linked (Better Auth's requireLocalEmailVerified,
      // default true): otherwise someone could sign up with another person's email and a password
      // of their own, wait for that person to arrive with Google, and keep a way in.
      trustedProviders: ["google"],
    },
  },
  user: {
    additionalFields: {
      jobTitle: { type: "string", required: false },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days
    updateAge: 60 * 60 * 24, // extend the session at most once a day
    // A signed copy of the session and user in a short-lived cookie (HttpOnly, HMAC-signed with
    // BETTER_AUTH_SECRET, so it can't be forged), so most requests skip the two lookups (session, then
    // user) that every page load otherwise starts with.
    //
    // The trade-off: a session removed from the database (sign out on another device, password reset)
    // keeps working on the other devices for up to maxAge. Household access is NOT affected: membership
    // and role come from the database on every request (lib/dal.ts), so removing a member is immediate.
    //
    // Pages (Server Components) can read this cookie but not renew it; Route Handlers and Server Actions
    // renew it, e.g. /api/notifications/unread, which the open app calls after every navigation.
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60,
    },
  },
  // Lets Server Actions set the login cookie. Must stay the last plugin.
  plugins: [nextCookies()],
});
