# Household Hub

A household finance app: track expenses, budgets and savings goals, and share them with the
people you live with. Built with [Next.js](https://nextjs.org), PostgreSQL and
[Drizzle ORM](https://orm.drizzle.team).

## How the code is organised

- **Server pages are the containers.** Each `src/app/(app)/*/page.tsx` gets the signed-in user's
  household context from the Data Access Layer (`src/lib/dal.ts`), loads data through the services in
  `src/lib/services`, and turns it into ready-to-show labels (money, dates) with the pure functions in `src/lib`.
- **The policy** (`src/lib/policy.ts`) is the single source of truth for who may do what. It is
  attribute-based: a rule looks at the user (role, household), the resource (whose notification, which
  member, which role an invite gives) and the environment. Pages use `can()` only to decide which
  buttons to show; the services enforce the same rules.
- **Services** (`src/lib/services`) are the only code that reads or changes the database (ESLint
  enforces it). Each function authorizes with the policy, validates its input with a Zod schema
  (`src/lib/validation.ts`), runs the queries scoped to the household, and handles side effects
  (refreshing pages, live updates, notifications). They return translation keys, never text.
- **Presentational components** in `src/components` receive those labels as props and only render
  (e.g. `RecentExpenses`, `NotificationList`, `ToastStack`, the charts).
- **Client containers** hold browser state and wire it to presentational parts: e.g.
  `ExpenseTrackerPanel` (form + optimistic list), `LiveUpdates` (live connection + messages), `SideNav`.
- **Custom hooks** in `src/hooks` keep that logic reusable and testable on its own:
  `useLiveUpdates`, `useUnreadCount`, `usePendingExpenses` (optimistic UI), `useDismiss`.
- **Server Actions** in `src/lib/actions` are thin adapters: they read the form, call a service, and
  translate its result into what the form shows (`src/lib/action-state.ts`).

## Languages

The app is in English and Greek. Each person picks a language on the Account page (saved to their
account and a cookie, like the theme); visitors who haven't chosen get their browser's language, and
the sign-in pages have a language switch.

- **Messages** are in `src/i18n/messages/<language>/<area>.json`, one file per area of the app. Every
  message must exist in both languages with the same `{placeholders}`: a unit test checks this.
- **Server Components and Server Actions** translate with `const t = await getTranslations("budget")`
  (`src/i18n/server.ts`). **Client Components** use `useTranslations("budget")` and `useLocale()`
  (`src/i18n/client.tsx`).
- **A page sends the browser only the messages its Client Components need**: wrap it in
  `<Messages namespaces={["budget"]}>` (`src/i18n/MessagesProvider.tsx`). The root layout already
  provides `common` and `errors`. A missing message shows as `budget.someKey` on the page.
- **Amounts and dates** follow the language: pass the locale to `formatMoney`, `formatDay` and
  `formatMonth` (`1.250,50 €` and `18 Νοε 2026` in Greek).
- **Notifications and live messages** store their values, not finished sentences, so each person
  reads them in their own language.
- **Adding a language:** add it to `LOCALES` in `src/i18n/config.ts` (with its date and number
  locales), copy `messages/en` to `messages/<language>`, translate, and add the files to
  `messages/index.ts` and to the check constraint on `user_preference.locale`.

## Requirements

- [Node.js](https://nodejs.org) 26 (LTS), the version in `.nvmrc`
- [PostgreSQL 17](https://www.postgresql.org/download/) installed (only its programs are used;
  the project runs its own private database server, so no admin password is needed)
- Optional: [pgAdmin 4](https://www.pgadmin.org) to browse the database

The scripts expect PostgreSQL in `C:\Program Files\PostgreSQL\17\bin`. If yours is elsewhere,
set the `PG_BIN` environment variable to its `bin` folder.

## First-time setup

```bash
npm install          # install dependencies
npm run db:init      # create the local database server, user and database (once per computer)
npm run db:migrate   # create the tables
```

`db:init` does the following:

- Creates a PostgreSQL server for this project in
  `%LOCALAPPDATA%\household-hub\pgdata`, listening on **localhost:5433**.
- Generates passwords and writes `DATABASE_URL` to `.env.local`, which is never committed.
- Saves the database admin (`postgres`) password in
  `%LOCALAPPDATA%\household-hub\postgres-superuser-password.txt`.

The main settings are listed, with what they're for, in [`.env.example`](.env.example). Copy the
ones you need into `.env.local`.

## Starting the app (every day)

```bash
npm run db:start     # start the database (needed after every computer restart)
npm run dev          # start the website
```

Open [https://localhost:3000](https://localhost:3000). The site runs on HTTPS (banks only send people back to a secure
address). The first `npm run dev` creates a certificate for localhost in `certificates/` (not committed)
and asks Windows to trust it; accept the prompt. If creating it fails behind antivirus (Kaspersky), run
`$env:NODE_USE_SYSTEM_CA = "1"` in that terminal first.

The first time, choose **Create an account**. Signing up creates your household and makes you
its **owner**. Every page except sign-in and sign-up requires you to be signed in.

New accounts must **confirm their email** before they can sign in. Locally, no email is really
sent: the email, including the confirmation link, is printed in the terminal running
`npm run dev`. Ctrl+click the link to open it. Accounts created before email confirmation was
added aren't confirmed yet. Sign in once, and a fresh link appears in the terminal.

- **Forgot your password?** Use the link on the sign-in page. The reset link (in the terminal
  locally) works once, for 1 hour, and signs you out on every device.
- **Signing other devices out takes up to 5 minutes.** The session is cached in a signed cookie
  (`cookieCache` in `src/lib/auth.ts`) so most requests skip the session lookups. A device already
  signed in keeps that copy until it expires. Access to the household is checked against the database
  on every request, so removing a member or changing their role applies immediately.
- **Change your password** on the **Account** page (side menu, or click your name).
- **Invite household members** on the **Members** page (owner only). They get an email link
  (7 days, single use), choose their own password and join as **Editor** or **Viewer**.
  Locally, the invite link appears in the terminal.

## Reminders

Bills from the Budget page can get a next due date, and the Reminders page keeps a list of tasks.
A daily job, `/api/cron/reminders`, sends what's due: an in-app alert per bill or task (on the day, or
the chosen number of days before), then one email per person with what they got. Each alert is sent
once, so running the job again, or a day late, is harmless.

To run it locally, set `CRON_SECRET` in `.env.local` and call it with the secret:
`curl -H "Authorization: Bearer $CRON_SECRET" https://localhost:3000/api/cron/reminders`. Without
`SMTP_URL` the emails are printed in the `npm run dev` terminal.

## Email

| Variable     | What it does                                                                   |
| ------------ | ------------------------------------------------------------------------------ |
| `SMTP_URL`   | Mail server to send through, e.g. `smtps://user:password@smtp.example.com:465` |
| `EMAIL_FROM` | Sender shown to recipients, e.g. `Household Hub <no-reply@yourdomain.com>`     |

- **Without `SMTP_URL`**: emails are printed in the `npm run dev` terminal.
- To see emails as a real inbox locally, run [Mailpit](https://mailpit.axllent.org) (one
  program, no install or admin rights needed). Then add `SMTP_URL=smtp://localhost:1025` to
  `.env.local` and open http://localhost:8025.
- If a password in `SMTP_URL` contains special characters (`@`, `:`, `/`, `#`), URL-encode them.
- **"self-signed certificate in certificate chain" when sending** means antivirus or a company network
  is inspecting the mail connection (e.g. Kaspersky does this on ports 465 and 587). Resend also
  listens on **2465** (SSL) and **2587** (STARTTLS), which such tools usually leave alone:
  `SMTP_URL=smtps://resend:<API key>@smtp.resend.com:2465`.

`.env.local` also holds `BETTER_AUTH_SECRET` (signs login sessions; keep it secret) and
`BETTER_AUTH_URL` (the site's address, `https://localhost:3000`).

If the app shows `ECONNREFUSED ... 5433` errors, the database isn't running. Run
`npm run db:start`.

## Sign in with Google

"Continue with Google" shows on the sign-in and sign-up pages once `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` are set. To get them (free):

1. Open [Google Cloud Console](https://console.cloud.google.com/), and create a project (top bar,
   project picker, **New project**, e.g. "Household Hub").
2. **APIs & Services → OAuth consent screen** (called **Google Auth Platform** in newer consoles):
   **Get started**, app name "Household Hub", your support email, audience **External**, your
   contact email. While the app is in
   **Testing**, only the Google accounts added under **Audience → Test users** can sign in; click
   **Publish app** when everyone should (the `email`, `profile` and `openid` scopes need no review).
3. **Clients → Create client** (or **Credentials → Create credentials → OAuth client ID**):
   type **Web application**, then:
   - **Authorized JavaScript origins:** `https://localhost:3000`
   - **Authorized redirect URIs:** `https://localhost:3000/api/auth/callback/google`
4. Copy the **Client ID** and **Client secret** into `.env.local` as `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`, and restart `npm run dev`.

The redirect URI must match exactly (`http` vs `https`, `www.` or not, no trailing slash), or Google
shows `redirect_uri_mismatch`. Someone who signs in with Google using the email of an existing,
confirmed account gets into that account; a new Google user goes on to create their household.

## Market data on the dashboard

The "Markets & news" panel uses public services that need no API key: ECB exchange rates through
[Frankfurter](https://frankfurter.dev) and the BBC News Business RSS feed. Answers are cached on the
server for 15 minutes (`MARKET_CACHE_SECONDS`); if a refresh fails, the last good copy is shown and
marked as not up to date. To use other sources, set `RATES_API_URL`, `NEWS_FEED_URL` and
`NEWS_SOURCE_NAME`. The browser tests use a local stand-in (`e2e/market-stub.mts`) instead.

On a network that inspects HTTPS with its own certificate (common on company networks), Node.js
rejects the connection and the panel says it couldn't load. Node has to be told to trust Windows'
certificates **before it starts**, so this goes in your Windows user environment, not in `.env.local`:
with Node.js 22.15 or newer, run `setx NODE_OPTIONS "--use-system-ca"` once and open a new terminal.
(On older Node.js, export the company root certificate and point `NODE_EXTRA_CA_CERTS` at the file instead.)

## AI month summary

On the Insights page, **Month in review (AI)** has a language model summarize a month and flag
anything unusual: categories over their limit or far above their usual level, unusually large
expenses, likely duplicates. Owners and editors can have one written; everyone in the household
reads it.

- **Turning it on:** set one key in `.env.local`. Without one the panel is hidden.

  | Key                 | Model                                        | Cost                                                            |
  | ------------------- | -------------------------------------------- | --------------------------------------------------------------- |
  | `GEMINI_API_KEY`    | Google's Gemini 3.5 Flash-Lite (the default) | free tier: a key from <https://aistudio.google.com>, no billing |
  | `ANTHROPIC_API_KEY` | Anthropic's Claude Haiku 5.5                 | about a tenth of a cent per summary                             |

  With both set, Gemini is used unless `AI_PROVIDER=anthropic`. Create the Gemini key in its own
  Google Cloud project, without billing (not the one for "Sign in with Google"): then it can only
  ever use the free tier, and it can be deleted without touching sign-in.

- **The free tier's catches:** a few requests per minute and a daily quota (past it, the panel
  says the service is busy), and Google may use what is sent to improve its products. So it's for
  showing the feature on demo data; the panel says where the data goes. Claude doesn't train on it.
- **What is sent:** for the chosen month, each expense's date, amount, category and description
  (not notes or who paid), category totals, limits and the 3 months before, and the planned income and
  bills. Nothing else, and no names or email addresses.
- **Cost control:** a summary is saved (table `month_summary`) and shown again for free until the
  month's expenses change (or the model does); a household can have at most 10 written per 24 hours
  (`SUMMARY_DAILY_LIMIT`). Each one writes an `ai_summary` line with its model and token counts to the
  log.
- **How it works:** `src/lib/ai/` (the providers, behind one interface: a streamed answer in a JSON
  shape), `src/lib/month-summary.ts` (prompt, answer schema, checks),
  `src/app/api/insights/summary/route.ts` (streams the answer), `src/components/Insights/MonthSummary.tsx`
  (shows it as it's written). The browser tests answer with a Gemini stand-in (`e2e/ai-stub.mts`), so
  they never call a real API; `tests/unit/ai-providers.test.ts` runs both providers against it.

## AI assistant

**Ask AI**, at the bottom right of every signed-in page, opens the AI assistant. It answers
questions about the household's money ("What were our biggest expenses last month?") and about using
the app ("How do I invite someone?", "What can I do on this page?"). The model looks things up itself
with four read-only tools (tool calling): `spending_by_month`, `find_expenses` (up to 25 of the
matches, with their count and total), `budget_overview` (limits, this month's spending, planned income
and bills) and `app_help` (the app's guide for a topic, `src/lib/app-guide.ts`). It uses the same key
and model as the month summary, and is hidden without one.

- **Read-only:** there are no tools that change data, and each tool reads through the same services
  and policy checks as the pages, so the model sees only what the asker can see. Every member can ask,
  viewers too (policy `assistant.ask`).
- **Knows where you are:** each question carries the page it was asked on, so "this page" works.
- **The app guide:** one entry per page and for getting started, naming buttons and fields exactly as
  the English pages do. `tests/unit/app-guide.test.ts` fails when a named label no longer exists, so
  update the guide when a page changes. For Greek, the tool adds the Greek for each of those labels
  from the message files.
- **What the window shows:** the question at once ("Sending…" until the server takes it; "Not sent"
  with Retry and Remove if it fails), the answer as it's written, and under it what it's based on: each
  lookup, a warning when a search read only part of what it matched, and a note when an answer looked
  nothing up. The conversation carries on from page to page; "New conversation" starts over.
- **What is sent:** the question, the conversation so far (its last 12 messages), the page's address
  and the tools' results: dates, amounts, titles and category names. No names of people or email
  addresses. The conversation isn't stored; it's gone after a reload.
- **Cost control:** at most 4 requests to the model per question (the last can't call tools), 40
  questions per household per 24 hours (`CHAT_DAILY_LIMIT`, counted in table `ai_chat_turn` with the
  token use), questions up to 500 characters. The window's code loads only when it's first opened.
  Each question writes an `ai_chat` line to the log.
- **How it works:** `src/lib/ai/` (`chat()`: the tool loop for both providers), `src/lib/assistant.ts`
  (instructions, tool inputs, reading a request), `src/lib/services/assistant.ts` (the tools),
  `src/app/api/assistant/route.ts` (streams the answer and the lookups),
  `src/components/Assistant/` (the button and the window, mounted in the app layout). The stand-ins in
  `e2e/ai-stub.mts` call tools too (`e2e/assistant.spec.ts`).

## Importing bank statements

**Transactions → Import a bank statement** reads the list of transactions exported from a bank's
e-banking (CSV, Excel .xlsx, or the HTML table some banks save as .xls; not PDF or old binary .xls),
up to 900 KB and 2,000 rows. Nothing is saved until you click Import. Owner and editors only.

- **Columns:** found from the header row in Greek or English (`Ημερομηνία`, `Αιτιολογία`, `Ποσό`,
  `Χρέωση`/`Πίστωση`, `Χ/Π`, `Date`, `Amount`…), below any account details. Amounts like `1.234,56`
  and dates like `03/11/2026` are read. Amounts without a sign take it from a charge/credit column
  (`Χ`/`Π`, e.g. Alpha Bank's `Πρόσημο ποσού`). If the guess is wrong, "Wrong columns? Change them"
  picks the date, description, amount and Χ/Π columns by hand.
- **Dates to import:** From/To above the table limit which rows are shown and imported.
- **What's offered:** money going out only (income is on the Finances page). Rows imported before are
  marked and can't be added again. Rows with the same day and amount as an expense typed in by hand
  are shown unselected. Rows in a month closed for changes are left out.
- **Categories:** suggested from the category used most for earlier expenses with the same
  description; the rest start in "Other" (a category named Other, Άλλα, Λοιπά or Διάφορα). Every row's
  category can be changed. A household without one gets "Other" when an import first uses it (an
  archived one is restored); new households start with it. Card and reference numbers are dropped
  from the bank's description.
- **No duplicates:** each imported expense stores a fingerprint of its bank transaction
  (`expense.import_key`, unique per household): date, amount, description, and how many identical ones
  came before it in the file. Importing the same statement, or one covering the same days, adds
  nothing twice.
- **How it works:** `src/lib/statement-file.ts` (reading the file), `src/lib/statement-import.ts`
  (columns, amounts, dates, fingerprints), `src/lib/services/statement-import.ts` (preview and
  import), `src/components/Transactions/StatementImport.tsx`. Tests: `tests/unit/statement-import.test.ts`
  and `e2e/statement-import.spec.ts`.

## Connected banks

**Finances** reads bank accounts directly, read-only, through [Enable Banking](https://enablebanking.com)
(PSD2 account information): each account's balance, and the money going out of it, which waits in
"From your bank" (Transactions → Import a bank statement, above the file import) to become expenses,
with the same review as the statement import. It lists this month's first; "Show … from earlier
months" adds the rest. Balances are on the dashboard too.

- **The site:** set `BANK_CREDENTIALS_SECRET` (32+ random characters, `.env.example`). Without it,
  Finances only points to the statement import.
- **Each household's own application** (optional, owner): restricted mode at Enable Banking only reads
  the accounts linked to that application, so every household brings its own. On Finances, **Connect a
  bank → Set up bank connections** shows the steps: sign up at enablebanking.com, register a
  **production** application with the redirect URL `<BETTER_AUTH_URL>/api/bank/callback`
  (`https://nestestia.com/api/bank/callback` on the live site, `https://localhost:3000/api/bank/callback`
  locally), keep the `.pem` key the browser makes, "Activate by linking accounts" (log in at each bank
  there; restricted mode is free), then enter the application id and the key. Saving asks Enable
  Banking first (`GET /application`): the key must belong to the id, the application be active and
  have this site's redirect URL. The key is stored encrypted (AES-256-GCM, `src/lib/secret-box.ts`,
  table `bank_credential`) and never sent back to the browser. **Change** to another application ends
  the old connections (reconnect keeps the accounts' history); **Remove** disconnects every bank.
- **Connecting:** the owner picks the bank on Finances, logs in at the bank and chooses the
  accounts; the bank sends them back to `/api/bank/callback`. A random `state`, kept in a short-lived
  cookie, makes sure the answer is for this browser. The consent lasts up to 180 days (the bank may
  allow less); from two weeks before it ends Finances and the dashboard ask to **Reconnect**, which
  moves the accounts to the new consent and keeps their history. **Remove** ends the consent at the bank;
  imported expenses stay.
- **Syncing:** every morning (`/api/cron/bank-sync`, 04:00 UTC, with `CRON_SECRET`) and with **Sync now**
  (owner and editors, at most once a minute). Each sync reads the balances and the booked transactions
  from a week before the last sync (the 1st of last month the first time). Banks allow about 4 reads a
  day without the person present; Sync now counts as the person present.
- **Who:** the owner connects, reconnects and removes banks; owner and editors sync and import; viewers
  see the balances.
- **No duplicates:** each bank transaction has a fingerprint (the bank's entry reference with the account,
  or else its date, amount and description), kept in `bank_transaction` and, once imported, in
  `expense.import_key`. A payment typed in by hand or imported from a statement with the same day and
  amount is shown as "Check".
- **How it works:** `src/lib/enable-banking.ts` (the API, each call signed with the household's key in an
  RS256 JWT), `src/lib/bank-sync.ts`
  (reading transactions and balances, consent dates), `src/lib/services/bank.ts`, `src/app/api/bank/`,
  `src/components/Bank/`, `src/app/(app)/budget/page.tsx`. Tests: `tests/unit/bank-sync.test.ts`,
  `tests/unit/secret-box.test.ts` and `e2e/bank.spec.ts`, against a
  stand-in for the API (`e2e/bank-stub.mts`).

## Profile photos

**Account → Profile → Choose a photo** takes any picture the browser can open. The browser crops it to
the middle square and makes it a 256×256 JPEG before sending (`src/components/Account/PhotoForm.tsx`).
The server accepts only JPEG, PNG or WebP up to 200 KB, checked from the file's first bytes, never
SVG (`src/lib/services/avatars.ts`). Photos are stored in the database (table `user_avatar`), not in a
file store. `/api/avatar/<user id>?v=<version>` serves a photo to its owner and the members of their
household only, and is cached by the browser until the photo changes. Without an uploaded photo, the
top bar shows the Google profile picture, or the person's initials.

## Offline

Without a connection the app still opens, view only, with each main page as it was last loaded. A
bar at the top says so and when the page was saved; everything that needs the server is greyed out.
When the server answers again, the live page comes back by itself.

- `public/sw.js` is the service worker. It saves the pages (HTML), the alerts and photos, and the
  scripts and styles they need: when the app opens, when a page is visited, and after a change. It
  runs in production builds only (`npm run build`, then `npm start`), not with `npm run dev`.
- Only the pages in its `PAGES` list are saved, without filters or later pages of a list. Add new
  main pages there.
- `src/components/Offline/OfflineSupport.tsx` shows the bar and stops changes: every form, and
  controls marked `data-needs-connection`. Mark a new button that calls the server without a form.
- Signing out deletes the saved pages. A device signed out from elsewhere keeps them until it's next
  online.
- Tested in `e2e/offline.spec.ts`.

## Privacy policy and terms

`/privacy` and `/terms` are public pages (no sign-in), linked under the sign-in and sign-up pages, in
the sign-up form and at the bottom of the Account page; there is no menu item. The texts are in
`src/components/Legal/PrivacyPolicy.tsx` and `TermsOfUse.tsx`, in English and Greek side by side; the
operator's name and contact email and the "Last updated" date are in `LegalDocument.tsx`.

- **Keep them true to the code:** a new kind of data stored, a new outside service (email, AI, banks,
  hosting), or a new cookie means updating both languages and `LEGAL_UPDATED`.
- **Deleting an account** has no button yet: people ask by email, and the policy promises it within
  30 days.

## Database commands

| Command                | What it does                                                |
| ---------------------- | ----------------------------------------------------------- |
| `npm run db:start`     | Start the local database server                             |
| `npm run db:stop`      | Stop it                                                     |
| `npm run db:status`    | Show whether it is running                                  |
| `npm run db:migrate`   | Apply new migrations (run after pulling schema changes)     |
| `npm run db:generate`  | After editing `src/db/schema/`, create a new migration file |
| `npm run db:studio`    | Browse and edit data in the browser (Drizzle Studio)        |
| `npm run db:init-test` | Create the separate database the browser tests use (once)   |

See [schema.md](schema.md) for the tables and the permission rules.

## Tests

| Command              | What it does                                                         |
| -------------------- | -------------------------------------------------------------------- |
| `npm test`           | Unit and component tests (Vitest), a few seconds, no database needed |
| `npm run test:watch` | The same, re-running as you edit                                     |
| `npm run test:e2e`   | Browser tests (Playwright) of the main user flows, about 2 minutes   |

The browser tests build the app, start it on port 3100 and use it like a person would, signed in
as an owner, an editor and a viewer. They use their own database, `household_hub_test`, and
wipe it on every run, so your own data is never touched. Before the first run:

```bash
npm run db:start      # if it isn't running
npm run db:init-test  # once: creates the test database and adds TEST_DATABASE_URL to .env.local
```

- Tests live in `e2e/`. Each file starts from a fresh test household (`e2e/helpers/db.ts`).
- Locally they run in Microsoft Edge. To use Playwright's own Chromium instead, run
  `npx playwright install chromium` and set `E2E_BROWSER_CHANNEL=chromium`.
- After a failure, `npx playwright show-report` opens the report with screenshots and a
  step-by-step trace of each failed test.
- CI runs all of them on every push and pull request (`.github/workflows/ci.yml`).

## Viewing the database in pgAdmin 4

1. Make sure the database is running: `npm run db:status`. If it isn't, run `npm run db:start`.
2. In pgAdmin, right-click **Servers** → **Register** → **Server...**
3. **General** tab: **Name** `Household Hub (local)`
4. **Connection** tab:
   | Field | Value |
   | -------------------- | ------------------------------------------------------------------ |
   | Host name/address | `localhost` |
   | Port | `5433` |
   | Maintenance database | `postgres` |
   | Username | `postgres` |
   | Password | contents of `%LOCALAPPDATA%\household-hub\postgres-superuser-password.txt` |
   | Save password? | on |
5. Click **Save**.
6. Browse to **Household Hub (local)** → **Databases** → **household_hub** →
   **Schemas** → **public** → **Tables**.
   - To see rows, right-click a table → **View/Edit Data** → **All Rows**.
   - To write SQL, select the database, then **Tools** → **Query Tool**.

Notes:

- Port **5433** is this project's server. A PostgreSQL on port 5432 is a different server
  (for example one installed by IT) and doesn't contain this project's data.
- `postgres` is the admin account, so pgAdmin lets you change anything. Be careful when editing
  or deleting rows by hand.
- Change tables through Drizzle (`src/db/schema/` → `db:generate` → `db:migrate`), not in
  pgAdmin. Otherwise the migration history and the real database drift apart.
- The `drizzle` schema holds the migration history. Don't edit it.
