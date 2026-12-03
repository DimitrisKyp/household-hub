# Household Hub TODO

## Live site

Live at https://nestestia.com on Vercel + Supabase (README, "Hosting on Vercel + Supabase").

- [ ] Make the first backup (README, "Backups"), then one now and then: free Supabase has none.
- [ ] **Apply migration `0007_task_due_required` to the production database** before (or with)
      the deploy of the reminders calendar. It gives old undated tasks today's date, then makes
      the due date required; the new code expects every task to have one.
- [ ] **Apply migration `0008_reminder_emails` to the production database** with the deploy of
      the reminder email retry (adds `notification.emailed_at`; the job reads it).

## Features

- [ ] **Reminder emails aren't arriving.** The sending code is in place (`/api/cron/reminders` →
      `src/lib/email.ts`). Fixed in code: a failed email used to be lost for good (the in-app alert
      already existed, so later runs skipped it); now it's retried for 48 hours (migration 0008).
      Check where delivery stops (the cron log's `emailErrors` > 0 means SMTP is rejecting):
  - [ ] `CRON_SECRET` is set for the Production environment in Vercel, and the cron log shows
        `reminders_sent`.
  - [ ] Call it by hand: `curl -H "Authorization: Bearer <CRON_SECRET>" https://nestestia.com/api/cron/reminders`.
  - [ ] The sending domain is verified in Resend; check the spam folder.
  - [ ] Remember: an email goes out once, in the remind window or on the due date, and only for
        bills with "Set a reminder" on.

## Learning goals

Practise each one on this app, so it ends up in the code, not only in notes.

### Security

- [ ] **Authentication:** sessions vs tokens, cookies, CSRF / XSS, password handling, OAuth, and
      the common pitfalls.
  - [x] Audit: raw `/api/auth/*` endpoints closed (they skipped the app's attempt limits), open
        redirect via tab/newline in `?next=` fixed, security headers added (`e2e/auth-hardening.spec.ts`).
  - [ ] A strict Content-Security-Policy for scripts (XSS): a nonce per request made in
        `src/proxy.ts`; every page then renders on request, so measure the cost.
  - [ ] Per-IP limits trust the first `X-Forwarded-For` entry (`src/lib/request.ts`). Fine on Vercel
        and behind Traefik (both replace the header); behind a proxy that appends to it instead, the
        client could fake its address. Check this when moving to the real server.
  - [x] "Signed-in devices" on the Account page, with sign out per device and for all others
        (`e2e/sessions.spec.ts`).
  - [x] New passwords found in data breaches are refused (Have I Been Pwned, k-anonymity, fails
        open: `src/lib/breached-passwords.ts`, `e2e/password-breach.spec.ts`).
  - [ ] Idea: sign in with Google (OAuth).
- [ ] **Permissions with ABAC:** model policies from user, resource and environment attributes,
      and enforce them on the server, not only in the UI.

### Frontend quality

- [ ] **Performance:** measure and fix Core Web Vitals (LCP, INP, CLS); profile React re-renders
      and know when and how to fix them.
  - [x] Measured on the production build (4x CPU, slow 4G): LCP under 1 s, CLS under 0.02 and INP
        at most 152 ms on every page and main action. Guarded by `e2e/web-vitals.spec.ts` and
        `e2e/interactions.spec.ts`. The 7.5 s LCP in the dev log was dev-mode compiling.
  - [ ] Check real users' `web_vital` telemetry in production once there is traffic.
- [ ] **Accessibility:** audit against WCAG, test with a screen reader, write accessible
      components by default.
  - [x] Automated audit: axe WCAG 2.2 AA + best practices on every page in both themes, Greek pages,
        error states, keyboard focus, and reflow at 320 px (`e2e/accessibility.spec.ts`). Fixed: no
        h1 on the dashboard, pages scrolling sideways on narrow screens, category rows too wide.
  - [ ] By hand: a pass with a screen reader (NVDA on Windows, VoiceOver on a phone) through
        sign-up, adding an expense, the breakdown drawer and the transactions table.
- [ ] **Complex state:** choose the right kind (local, context, server, URL, store) and keep it
      predictable.
  - [x] Reviewed: server data from Server Components + router.refresh, filters in the URL, forms with
        useActionState, useOptimistic for new rows. Fixed the one weak spot: the unread count is now
        one store (`src/lib/unread-store.ts`) instead of copies synced by a window event, and it
        refreshes after each navigation.

### AI features

- [ ] **Add a real LLM feature**, e.g. categorize spending, summarize the month and flag anything
      unusual, import / export reports, or scan receipts.
- [ ] **Learn the hard parts:** streaming responses into the UI, tool calling, structured output,
      error states and loading UX, cost control, and a small evaluation set to check quality.
- [ ] **AI interfaces** (a frontend developer's edge): chat, streaming, optimistic updates, and
      showing uncertainty.

## Before moving to a real server

For the move to a real server later (VPS + Coolify + own domain).

### Must do before going live

- [ ] **On the real server, set `SMTP_URL` and `EMAIL_FROM` in Coolify** (port 465 is fine there).
      Without `SMTP_URL`, production sends no emails at all, so nobody can confirm their account or
      reset a password.
- [ ] **New `BETTER_AUTH_SECRET`** for production. Don't reuse the one in `.env.local`. Generate
      it with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
- [ ] **`BETTER_AUTH_URL`** = the real `https://` address. Links in emails are built from it.
      If both `www.` and the bare domain work, redirect one to the other, or add the second to
      `trustedOrigins` in `src/lib/auth.ts`.
- [ ] **Production database:** a PostgreSQL in Coolify, with `DATABASE_URL` pointing to it.
      Run `npm run db:migrate` on every deploy, before the new version starts.
- [ ] **Database backups:** turn on scheduled backups in Coolify and test restoring one once.
- [ ] **HTTPS only.** Coolify handles certificates. Login cookies are only marked `Secure`
      when the site is served over https.

### Server setup

- [ ] After the first deploy, check that Coolify's build log shows Node 26. If it doesn't, set
      the app's environment variable `NIXPACKS_NODE_VERSION=26` in Coolify.
- [ ] `scripts/local-db.mts` and the `db:init/start/stop/status` commands are for local
      development only. Don't use them on the server.

- [ ] **Live updates need a direct database connection** for `LISTEN` (`src/lib/live.ts`). If a
      connection pooler such as PgBouncer is ever put in front of PostgreSQL, it must not be in
      transaction mode for this app, or set `LIVE_DATABASE_URL` to a direct (or session mode)
      address: `live.ts` uses it for its listening connection.
- [ ] **Don't buffer `/api/events`** in the reverse proxy (Server-Sent Events). Coolify's Traefik
      streams by default; the route also sends `X-Accel-Buffering: no` for nginx. If a proxy
      closes idle connections sooner than every 25 s (the heartbeat), raise its timeout.

- [ ] **Outbound HTTPS** from the server to `api.frankfurter.dev` and `feeds.bbci.co.uk` (Markets &
      news panel). If the server can't reach them, the panel says so and the rest of the dashboard works.
- [ ] **Logs:** analytics and errors are JSON lines in the app's output (`"event":"server_error"`,
      `"page_view"`, `"web_vital"`, `"client_error"`). Keep Coolify's log retention long enough to
      look back, or forward them (e.g. to Sentry for errors, Plausible for visits) from `src/lib/telemetry.ts`.

### Fine for one server, revisit if the app grows

- [ ] The limit of one email per address per minute and the sign-in / password attempt limits
      (`src/lib/throttle.ts`) are kept in server memory. It resets on restart and isn't shared if the app ever runs on more than one server.
      Move it to Redis or the database then.

### Later features that depend on deployment

- [ ] On the real server, schedule the daily reminders job (README, "Reminders"): a cron task in
      Coolify calling `/api/cron/reminders` with `CRON_SECRET`.
- [ ] If profile pictures from other sites are allowed, add their hosts to `images.remotePatterns`
      in `next.config.mts` (otherwise `next/image` throws an error).
