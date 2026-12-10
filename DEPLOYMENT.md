# Deploying Household Hub

How the live site (https://nestestia.com) is hosted and released. Running the app locally is in
README.md.

## Vercel + Supabase (the live site)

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
   lines from `.env.production.local` into the first Key field of **Environment Variables**:

   | Variable             | Value                                                  |
   | -------------------- | ------------------------------------------------------ |
   | `DATABASE_URL`       | Supabase transaction pooler (port 6543)                |
   | `LIVE_DATABASE_URL`  | Supabase session pooler (port 5432)                    |
   | `DATABASE_POOL_MAX`  | `3`                                                    |
   | `BETTER_AUTH_SECRET` | a new random secret (see `.env.example`)               |
   | `BETTER_AUTH_URL`    | `https://nestestia.com`                                |
   | `SMTP_URL`           | `smtps://resend:<API key>@smtp.resend.com:465`         |
   | `EMAIL_FROM`         | `Household Hub <no-reply@mail.nestestia.com>`          |
   | `CRON_SECRET`        | a new random secret (for the reminders job)            |
   | `GEMINI_API_KEY`     | optional: the AI features (README, "AI month summary") |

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

## Fallback: running nestestia.com from your PC

The setup used before Vercel + Supabase, kept as a fallback. For development and personal use, until
the app has a real server (see "Future: moving to a real server"). Nothing is installed on the PC: VS Code's built-in port forwarding makes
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
2. **The live site's settings**: `.env.production.local` (git-ignored) holds the same values as
   Vercel: the Supabase database, `BETTER_AUTH_URL=https://nestestia.com`, email and the rest.
   `npm run build` and `npm start` read it (`npm run dev` doesn't), so in this mode the PC serves the
   live data from Supabase and sends real emails.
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
npm run build        # again after code changes, and after the browser tests (they rebuild it)
npm start
```

Then make sure VS Code's **Ports** panel shows port 3000 forwarded, and open https://nestestia.com.
Close it with Ctrl+C (or close VS Code), and the site shows "Currently offline".

- **`npm run build` and `npm start` on this PC always use the live database and send real emails**,
  since they read `.env.production.local`. Develop with `npm run dev`, which uses `.env.local`. The
  browser tests are safe: they override the database and email settings.
- **Use https://nestestia.com, not localhost**, while running this way: sign-in only accepts the
  address in `BETTER_AUTH_URL`. For everyday development keep using `npm run dev` and localhost.
- **If the forwarded address changes** (VS Code gives a new one), update `TUNNEL_URL` in the Worker.
- **How the Worker spots the app**: every app response carries the header `x-household-app`
  (`next.config.mts`). Anything else (no answer, or the tunnel's own error page) means offline.
- The tunnel address itself is public too, but hard to guess, and every page still needs a sign-in.
- **Moving to a real server later**: delete the Worker's custom domains (or the Worker), point
  `nestestia.com` at the server, and copy the values from `.env.production.local` into its settings.

## Feature settings on the live site

Set these in Vercel (Settings → Environment Variables, Production) and redeploy.

- **Reminders:** the daily job runs by itself at 05:00 UTC (`vercel.json`; on the free plan Vercel
  may run it any time within that hour). Set `CRON_SECRET`: Vercel sends it with each call, and the
  route refuses to run without it. Elsewhere (e.g. Coolify), schedule a daily request with the secret:
  `curl -H "Authorization: Bearer $CRON_SECRET" https://nestestia.com/api/cron/reminders`.
- **Email:** `SMTP_URL` and `EMAIL_FROM` are required. The app refuses to print emails in production,
  so links never end up in server logs. Any SMTP provider works (Resend, Brevo, Postmark, your mail
  host); most have a free tier but need the domain verified first.
- **Sign-in:** `BETTER_AUTH_SECRET` must be a new one, not the one in `.env.local`, and
  `BETTER_AUTH_URL` the site's `https://` address.
- **Sign in with Google:** in the Google Cloud client, also add the authorized domain
  `nestestia.com` (Branding), the origin `https://nestestia.com` and the redirect URI
  `https://nestestia.com/api/auth/callback/google`; then set `GOOGLE_CLIENT_ID` and
  `GOOGLE_CLIENT_SECRET`.
- **AI month summary and assistant:** set `GEMINI_API_KEY` (or `ANTHROPIC_API_KEY`).
- **Bank connections:** set `BANK_CREDENTIALS_SECRET` (a new random one, not the one in `.env.local`;
  README, "Connected banks"). Each household then sets up its own Enable Banking application on
  Finances, with `https://nestestia.com/api/bank/callback` among its redirect URLs. Keep the secret:
  if it changes, every household has to enter its key again. The daily sync runs at 04:00 UTC
  (`vercel.json`) with the same `CRON_SECRET` as the reminders.

## Future: moving to a real server

Not planned: the site stays on Vercel + Supabase (free tiers). Kept for if that ever changes: moving
to a server of our own (VPS + Coolify + own domain).

### Steps

1. Set up the server and Coolify, with a PostgreSQL database (checklist below).
2. Copy the data: `pg_dump` from Supabase as above, then
   `pg_restore --no-owner --no-acl -d "<new database>" backup.dump`.
3. In Coolify, set the same variables as on Vercel, but `DATABASE_URL` = the new database, and leave
   out `LIVE_DATABASE_URL` and `DATABASE_POOL_MAX`.
4. Point `nestestia.com` at the server in Cloudflare (instead of Vercel's records), then delete the
   Vercel project and, once you're happy, the Supabase project.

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

- [ ] **Per-IP limits trust the first `X-Forwarded-For` entry** (`src/lib/request.ts`). Fine on
      Vercel and behind Traefik (both replace the header); behind a proxy that appends to it instead,
      the client could fake its address. Check which one the real server's proxy does.

### Fine for one server, revisit if the app grows

- [ ] The limit of one email per address per minute and the sign-in / password attempt limits
      (`src/lib/throttle.ts`) are kept in server memory. It resets on restart and isn't shared if the app ever runs on more than one server.
      Move it to Redis or the database then.

### Scheduled jobs

- [ ] Schedule the daily reminders job (README, "Reminders"): a cron task in Coolify calling
      `/api/cron/reminders` with `CRON_SECRET`.
