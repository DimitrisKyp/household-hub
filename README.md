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

Every setting the app reads is listed, with what it's for, in [`.env.example`](.env.example). Copy the
ones you need into `.env.local` (development) or set them in Coolify (production).

## Starting the app (every day)

```bash
npm run db:start     # start the database (needed after every computer restart)
npm run dev          # start the website
```

Open [http://localhost:3000](http://localhost:3000).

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

## Hosting on Vercel + Supabase

The current plan for nestestia.com (free, personal use): the app runs on **Vercel**, the database on
**Supabase**, DNS and email records stay at **Cloudflare**, email goes through **Resend**. Nothing in
the code is specific to Vercel or Supabase: it's a normal Next.js app talking to a normal PostgreSQL
database through environment variables, so moving to a VPS later only means changing settings.

### Supabase (the database)

1. Create a project in **EU (Frankfurt)** and keep its database password.
2. **Connect** (top of the project page) shows the connection strings. Use the **pooler** ones (the
   direct connection needs IPv6):
   - **Transaction pooler** (port **6543**) → `DATABASE_URL` on Vercel.
   - **Session pooler** (port **5432**) → `LIVE_DATABASE_URL` on Vercel (live updates need a
     connection of their own), and for running migrations and copying data from your PC.
3. Create the tables, from the project folder in PowerShell (a variable set like this wins over
   `.env.local`, and only lasts for that terminal):
   ```powershell
   $env:DATABASE_URL = "<session pooler>"; npm run db:migrate; Remove-Item Env:DATABASE_URL
   ```

Free plan limits that matter: the project **pauses after a week without use** (restore it from the
dashboard), and there are **no downloadable backups**, so make your own (see "Backups" below).

### Vercel (the app)

1. **Add New → Project** → import the GitHub repo. Framework: Next.js (detected).
2. **Settings → Environment Variables**, for **Production only** (untick Preview and Development, so
   preview deployments of `develop` can't reach the live database). On the import screen, paste the
   lines from `.env.vercel.local` into the first Key field of **Environment Variables**:

   | Variable             | Value                                          |
   | -------------------- | ---------------------------------------------- |
   | `DATABASE_URL`       | Supabase transaction pooler (port 6543)        |
   | `LIVE_DATABASE_URL`  | Supabase session pooler (port 5432)            |
   | `DATABASE_POOL_MAX`  | `3`                                            |
   | `BETTER_AUTH_SECRET` | a new random secret (see `.env.example`)       |
   | `BETTER_AUTH_URL`    | `https://nestestia.com`                        |
   | `SMTP_URL`           | `smtps://resend:<API key>@smtp.resend.com:465` |
   | `EMAIL_FROM`         | `Household Hub <no-reply@mail.nestestia.com>`  |
   | `CRON_SECRET`        | a new random secret (for the reminders job)    |
   | `GEMINI_API_KEY`     | optional: "AI month summary" below             |

3. **Settings → Functions → Function Region**: **Frankfurt (fra1)**, next to the database.
4. **Settings → Domains**: add `nestestia.com` and `www.nestestia.com`, then add the DNS records
   Vercel shows (**Show DNS configuration**) in Cloudflare, set to **DNS only** (grey cloud). Both
   are CNAMEs to a `….vercel-dns-0xx.com` name, also for `@` (Cloudflare flattens it). Remove the
   Cloudflare Worker's custom domains first (Workers & Pages → nestestia → Settings → Domains &
   Routes), or the Worker keeps answering.
   - `nestestia.com` must be **Connect to an environment → Production**, and `www.nestestia.com`
     **Redirect → 308 → nestestia.com**. Adding `www` can make Vercel flip it the other way round
     (bare domain redirecting to www): undo that, since sign-in and email links use
     `BETTER_AUTH_URL` = the bare domain.

### Releasing

Work on `develop`; merging `develop` into `main` (a pull request) deploys to nestestia.com by itself.
If the release adds a migration (a new file in `drizzle/`), run `npm run db:migrate` against the
session pooler (Supabase, step 3) **before** merging, so the new code doesn't meet old tables.

How the app copes with serverless hosting: live updates reconnect every few minutes (Vercel ends long
requests; the browser catches up by itself), the sign-in attempt limits and the markets cache are per
copy of the app, and Vercel keeps logs only briefly.

### Backups

Supabase's free plan has none you can download. From your PC, now and then (PostgreSQL's tools are
installed with the local database):

```bash
pg_dump --no-owner --no-acl -n public -n drizzle -Fc -f backup-YYYY-MM-DD.dump "<session pooler>"
```

### Moving to a VPS later

1. Set up the server and Coolify, with a PostgreSQL database (TODO.md, "Deployment checklist").
2. Copy the data: `pg_dump` from Supabase as above, then
   `pg_restore --no-owner --no-acl -d "<new database>" backup.dump`.
3. In Coolify, set the same variables as on Vercel, but `DATABASE_URL` = the new database, and leave
   out `LIVE_DATABASE_URL` and `DATABASE_POOL_MAX`.
4. Point `nestestia.com` at the server in Cloudflare (instead of Vercel's records), then delete the
   Vercel project and, once you're happy, the Supabase project.

## Running the app on nestestia.com from your PC

The setup used before Vercel + Supabase, kept as a fallback. For development and personal use, until
the app has a real server (see TODO.md, "Deployment checklist"). Nothing is installed on the PC: VS Code's built-in port forwarding makes
the app reachable, and a free Cloudflare Worker in front of `nestestia.com` passes visits to it. When
the PC, VS Code or the app is off, the Worker shows an "offline" page in English and Greek instead.

```
browser → nestestia.com (Cloudflare Worker) → VS Code tunnel (*.devtunnels.ms) → npm start on your PC
```

### One-time setup

1. **Cloudflare account** (free plan) at cloudflare.com: **Add a domain** → `nestestia.com`. Cloudflare
   shows two name servers. At papaki.com, open the domain's **Name servers** and replace papaki's
   with Cloudflare's. The domain stays registered at papaki; DNS (including the email records for
   Resend) is now managed in Cloudflare. The switch can take a few hours.
2. **Public address of the app**: create `.env.production.local` (git-ignored, read only by
   `npm run build` and `npm start`, not by `npm run dev`) with:
   ```
   BETTER_AUTH_URL=https://nestestia.com
   ```
   Add `SMTP_URL` and `EMAIL_FROM` there too once email is set up (see [Email](#email)). Until then
   the app sends no emails in this mode, so invitations and password resets won't arrive; signing
   in with an existing, confirmed account works. It uses the database from `.env.local`.
3. **Forward the port** once to get the tunnel address: start the app (below), then in VS Code open
   the **Ports** panel (next to Terminal) → **Forward a Port** → `3000`. Right-click it →
   **Port Visibility** → **Public**. Copy the **Forwarded Address**, e.g.
   `https://abc123-3000.euw.devtunnels.ms`. VS Code asks you to sign in with GitHub the first time.
4. **The Worker**: in Cloudflare, **Workers & Pages** → **Create** → **Hello World** worker, name it
   e.g. `nestestia`, **Deploy**, then **Edit code**. Replace the code with the whole of
   [`deploy/cloudflare-worker.js`](deploy/cloudflare-worker.js) and **Deploy**. Then in the Worker:
   - **Settings → Variables and Secrets → Add**: `TUNNEL_URL` = the forwarded address from step 3.
   - **Settings → Domains & Routes → Add → Custom domain**: `nestestia.com`, and again for
     `www.nestestia.com` (the Worker redirects www to the bare domain).
5. **Keep it private** (recommended, since this is for personal use): Cloudflare **Zero Trust**
   (free up to 50 people) → **Access → Applications → Add → Self-hosted**, domain `nestestia.com`,
   with a policy **Allow** → **Emails** → your own address(es). Visitors then have to enter a code
   sent to an allowed email before they see anything, even the sign-in page.

### Every time you want the site online

```bash
npm run db:start
npm run build        # again after code changes, and after the browser tests (they rebuild it)
npm start
```

Then make sure VS Code's **Ports** panel shows port 3000 forwarded, and open https://nestestia.com.
Close it with Ctrl+C (or close VS Code), and the site shows "Currently offline".

- **Use https://nestestia.com, not localhost**, while running this way: sign-in only accepts the
  address in `BETTER_AUTH_URL`. For everyday development keep using `npm run dev` and localhost.
- **If the forwarded address changes** (VS Code gives a new one), update `TUNNEL_URL` in the Worker.
- **How the Worker spots the app**: every app response carries the header `x-household-app`
  (`next.config.mts`). Anything else (no answer, or the tunnel's own error page) means offline.
- The tunnel address itself is public too, but hard to guess, and every page still needs a sign-in.
- **Moving to a real server later**: delete the Worker's custom domains (or the Worker), point
  `nestestia.com` at the server, and delete `.env.production.local`.

## Reminders

Bills from the Budget page can get a next due date, and the Reminders page keeps a list of tasks.
A daily job, `/api/cron/reminders`, sends what's due: an in-app alert per bill or task (on the day, or
the chosen number of days before), then one email per person with what they got. Each alert is sent
once, so running the job again, or a day late, is harmless.

- **On Vercel** the job runs by itself every day at 05:00 UTC (`vercel.json`; on the free plan Vercel
  may run it any time within that hour). Set `CRON_SECRET` in the project's environment variables:
  Vercel sends it with each call, and the route refuses to run without it.
- **Elsewhere** (e.g. Coolify), schedule a daily request with the secret:
  `curl -H "Authorization: Bearer $CRON_SECRET" https://nestestia.com/api/cron/reminders`.
- **Locally**, set `CRON_SECRET` in `.env.local` and run the same `curl` against
  `http://localhost:3000`. Without `SMTP_URL` the emails are printed in the `npm run dev` terminal.

## Email

| Variable     | What it does                                                                   |
| ------------ | ------------------------------------------------------------------------------ |
| `SMTP_URL`   | Mail server to send through, e.g. `smtps://user:password@smtp.example.com:465` |
| `EMAIL_FROM` | Sender shown to recipients, e.g. `Household Hub <no-reply@yourdomain.com>`     |

- **Without `SMTP_URL`** (local development): emails are printed in the `npm run dev` terminal.
- **In production `SMTP_URL` is required.** The app refuses to print emails there, so links
  never end up in server logs. Any SMTP provider works (Resend, Brevo, Postmark, your mail host).
  Most providers have a free tier, but they need you to verify your domain first.
- To see emails as a real inbox locally, run [Mailpit](https://mailpit.axllent.org) (one
  program, no install or admin rights needed). Then add `SMTP_URL=smtp://localhost:1025` to
  `.env.local` and open http://localhost:8025.
- If a password in `SMTP_URL` contains special characters (`@`, `:`, `/`, `#`), URL-encode them.
- **"self-signed certificate in certificate chain" when sending** means antivirus or a company network
  is inspecting the mail connection (e.g. Kaspersky does this on ports 465 and 587). Resend also
  listens on **2465** (SSL) and **2587** (STARTTLS), which such tools usually leave alone:
  `SMTP_URL=smtps://resend:<API key>@smtp.resend.com:2465`.

`.env.local` also holds `BETTER_AUTH_SECRET` (signs login sessions; keep it secret, and use a
different one in production) and `BETTER_AUTH_URL` (the site's address, `http://localhost:3000`
locally).

If the app shows `ECONNREFUSED ... 5433` errors, the database isn't running. Run
`npm run db:start`.

## Sign in with Google

"Continue with Google" shows on the sign-in and sign-up pages once `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` are set. To get them (free):

1. Open [Google Cloud Console](https://console.cloud.google.com/), and create a project (top bar,
   project picker, **New project**, e.g. "Household Hub").
2. **APIs & Services → OAuth consent screen** (called **Google Auth Platform** in newer consoles):
   **Get started**, app name "Household Hub", your support email, audience **External**, your
   contact email. Under **Branding**, add the authorized domain `nestestia.com`. While the app is in
   **Testing**, only the Google accounts added under **Audience → Test users** can sign in; click
   **Publish app** when everyone should (the `email`, `profile` and `openid` scopes need no review).
3. **Clients → Create client** (or **Credentials → Create credentials → OAuth client ID**):
   type **Web application**, then:
   - **Authorized JavaScript origins:** `http://localhost:3000` and `https://nestestia.com`
   - **Authorized redirect URIs:** `http://localhost:3000/api/auth/callback/google` and
     `https://nestestia.com/api/auth/callback/google`
4. Copy the **Client ID** and **Client secret** into `.env.local` as `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`, and restart `npm run dev`. For the live site, add both to Vercel
   (Settings → Environment Variables, Production) and redeploy.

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

- **Turning it on:** set one key. Without one the panel is hidden. On Vercel, add it to the
  Production environment variables.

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
