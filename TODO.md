# Household Hub TODO

Finished items move to DONE.md.

## Live site

Live at https://nestestia.com on Vercel + Supabase (DEPLOYMENT.md).

- [ ] **Release:** merge `develop` into `main` (a new PR) to put the statement import, profile
      photos and the UI fixes live; migrations 0011 and 0012 are already in production. That deploy
      also turns the AI features on: Vercel reads `GEMINI_API_KEY` (added after the last deploy) only
      when it builds again.

## Features

- [ ] When the next reminder comes due, check its email arrives (`emailed_at` is set on the
      notification; the cron log's `emailErrors` > 0 means SMTP refused it). An email goes out
      once, in the remind window or on the due date, and only for bills with "Set a reminder" on.
- [ ] **Bank connections live** (the code is done: README, "Connected banks"; your Enable Banking
      application already has both redirect URLs): apply migration `0015_bank_credentials` to
      production, set `BANK_CREDENTIALS_SECRET` in Vercel, deploy (merge PR #10), then on Finances
      "Set up bank connections" with your application id and `.pem` key. The old
      `ENABLE_BANKING_APP_ID` / `ENABLE_BANKING_PRIVATE_KEY` variables aren't read any more.
- [ ] Create mobile app with the same server/database

Moving off Vercel + Supabase to a server of our own isn't planned; if it ever is, the checklist is
in DEPLOYMENT.md, "Future: moving to a real server".
