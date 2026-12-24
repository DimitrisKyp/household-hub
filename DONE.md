# Household Hub: done

Finished items moved here from TODO.md, newest first, with the commit that did them.

## Live site

- [x] Migration `0016_rate_limit` is applied to the production database (sign-in and email limits,
      shared by every copy of the app). (282d16b)
- [x] Migration `0015_bank_credentials` is applied to the production database (each household's
      own Enable Banking application, key encrypted). (1eda515)
- [x] Migrations `0013_bank_connections` and `0014_drop_assets` are applied to the production
      database (bank tables created; the `asset` table and its 2 rows dropped, without a backup). (5a2d77d)
- [x] Migration `0012_user_avatar` is applied to the production database (profile photos).
- [x] Migration `0011_expense_import_key` is applied to the production database
      (`expense.import_key`, for the statement import).
- [x] `GEMINI_API_KEY` is set in Vercel's Production environment variables (turns on the AI month
      summary and the assistant).
- [x] Migration `0010_ai_chat_turn` is applied to the production database. (45e727b)
- [x] Migration `0009_month_summary` is applied to the production database (the AI month summary's
      table). (59b7914)
- [x] Reminder emails: checked the whole path in production. The Vercel cron runs with
      `CRON_SECRET` (reminders created daily at 05:12 UTC), Resend accepts the SMTP login and
      mail from `mail.nestestia.com` (domain verified), and a test email reached the Gmail
      inbox, not spam. The 2 and 3 Dec reminders came before the retry (0008) and were already
      read, so they won't be re-sent. (1ab6280)

- [x] Migration `0008_reminder_emails` is applied to the production database
      (`notification.emailed_at`). (1ab6280)
- [x] Migration `0007_task_due_required` is applied to the production database (no undated tasks
      left). (4083e98)

## Learning goals

### AI features

- [x] **AI assistant on every page:** the chat moved from Insights to an "Ask AI" button in the app
      layout, and also answers how to use the app from a written guide (tool `app_help`, labels
      checked against the UI by a test, Greek labels from the message files). It knows the page it's
      asked on, and the conversation carries on between pages. README, "AI assistant". (4ee2225)
- [x] **Tool calling and AI interfaces:** "Ask about your household (AI)" on Insights. The model
      answers with read-only tools (spending by month, expense search, budget overview) in a tool
      loop written for both Gemini and Claude. The UI shows each question at once (optimistic, with
      Retry/Remove when it fails), streams the answer, and shows uncertainty: what each answer is
      based on, partial searches, answers that looked nothing up. Daily limit in `ai_chat_turn`
      (migration 0010). README, "Ask about your household". (2bed629)
- [x] **Free model for the showcase:** the month summary runs on Gemini 3.5 Flash-Lite's free tier
      by default (`GEMINI_API_KEY`), with Claude still supported (`ANTHROPIC_API_KEY`). Both sit
      behind one provider interface (`src/lib/ai/`); retries, timeouts and errors handled per
      provider, tested against stand-ins for both. README, "AI month summary". (37c29e6)
- [x] **A real LLM feature:** the AI month summary on Insights (Claude Haiku 5.5): summarizes a
      month and flags anything unusual. Practised: streaming structured output into the UI (a
      partial-JSON reader), validating and grounding the answer (references mapped back to ids,
      made-up ones dropped), error states and loading UX, cost control (stored answers, a daily
      limit, capped input, low effort), and a server-side ABAC rule. README, "AI month summary".
      (59b7914)

### Complex state

- [x] Reviewed how state is kept: server data from Server Components + `router.refresh`, filters in
      the URL, forms with `useActionState`, `useOptimistic` for new rows. Fixed the one weak spot:
      the unread count is one store (`src/lib/unread-store.ts`) instead of copies synced by a window
      event, and it refreshes after each navigation. (17ce5ff)

### Accessibility

- [x] Automated audit: axe WCAG 2.2 AA + best practices on every page in both themes, Greek pages,
      error states, keyboard focus, and reflow at 320 px (`e2e/accessibility.spec.ts`). Fixed: no h1
      on the dashboard, pages scrolling sideways on narrow screens, category rows too wide. (cdd6eeb)

### Performance

- [x] Measured on the production build (4x CPU, slow 4G): LCP under 1 s, CLS under 0.02 and INP at
      most 152 ms on every page and main action. Guarded by `e2e/web-vitals.spec.ts` and
      `e2e/interactions.spec.ts`. The 7.5 s LCP in the dev log was dev-mode compiling. (93589f7)

### Authentication

- [x] Sign in with Google on the sign-in and sign-up pages (Better Auth, state + PKCE, links to an
      existing confirmed account; README, "Sign in with Google"; `e2e/google-sign-in.spec.ts`).
      (bb0a05e)
- [x] Strict Content-Security-Policy: a nonce per request made in `src/proxy.ts` (`src/lib/csp.ts`),
      `'strict-dynamic'`, no inline handlers. No cost: every page already rendered per request
      (`e2e/auth-hardening.spec.ts`; perf guards unchanged). (faa12e8)
- [x] New passwords found in data breaches are refused (Have I Been Pwned, k-anonymity, fails open:
      `src/lib/breached-passwords.ts`, `e2e/password-breach.spec.ts`). (0af29fd)
- [x] "Signed-in devices" on the Account page, with sign out per device and for all others
      (`e2e/sessions.spec.ts`). (ae40a2c)
- [x] Audit: raw `/api/auth/*` endpoints closed (they skipped the app's attempt limits), open
      redirect via tab/newline in `?next=` fixed, security headers added
      (`e2e/auth-hardening.spec.ts`). (dad25d0)

### Permissions with ABAC

- [x] Policies from user, resource and environment attributes, enforced on the server
      (`src/lib/policy.ts`): closed months, editors delete only their own expenses (or any within a
      24-hour undo window), only a goal's owner withdraws from it (`e2e/permissions.spec.ts`). (ad638ef)

## Features

- [x] **Edit expenses:** "Edit" on a Transactions row changes a saved expense's description,
      amount, date, category or payer, under the same rule as Delete. (0f61433)
- [x] **Privacy policy and terms:** `/privacy` and `/terms` in English and Greek, public, linked
      under the sign-in pages, in the sign-up form and on the Account page. (4e5e241)
- [x] **Finances = income + bank:** "What you own" (assets, net worth) is gone, replaced by the
      connected banks' balances; the Bank page moved into Finances (`/bank` redirects there). The
      Excel export has a "Bank accounts" sheet instead of "Assets". Migration 0014 drops the `asset`
      table. (5a2d77d)

- [x] **Live bank connection (code):** a Bank page that connects Greek banks through Enable Banking
      (read-only PSD2, the owner logs in at the bank), shows each account's balance (also on the
      dashboard), syncs daily and with "Sync now", asks to reconnect two weeks before the consent ends,
      and lists money going out for review like the statement import (import or dismiss). Migration 0013. README, "Connected banks". (5a2d77d)

- [x] **Profile photos:** upload a photo on the Account page (cropped and resized in the browser,
      JPEG/PNG/WebP up to 200 KB checked by its bytes, stored in `user_avatar`, served only to the
      household by `/api/avatar/[userId]`). Replaces the `images.remotePatterns` item: uploaded photos
      come from the app itself. README, "Profile photos".

- [x] **Bank statement import:** Transactions → Import a bank statement reads CSV/Excel exports
      (Greek or English headers, Χ/Π column as in Alpha Bank), previews money going out with a date
      filter and a category per row ("Other" when nothing better is known), and never imports the
      same bank transaction twice (`expense.import_key`, migration 0011). README, "Importing bank
      statements". (ba73cd1)

- [x] Excel export of a household's data, with a time filter (Insights → "Download a report"). (c753e7c)
- [x] Reminder emails: a failed email is retried for 48 hours instead of being lost (migration
      0008). Production checks are still in TODO.md. (1ab6280)
