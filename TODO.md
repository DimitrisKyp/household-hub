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
- [ ] **Bank connections live** (the code is done: README, "Connected banks"): register a production
      application at enablebanking.com with the redirect URL `https://nestestia.com/api/bank/callback`,
      link your Piraeus and Alpha Bank accounts in its Control Panel (restricted mode, free), and check
      both banks appear on the Finances page's list. Then apply migrations `0013_bank_connections` and `0014_drop_assets` to
      the production database (0014 deletes the old "What you own" entries for good), set `ENABLE_BANKING_APP_ID` and `ENABLE_BANKING_PRIVATE_KEY` in Vercel, and
      deploy. Locally the same two variables in `.env.local`; whether Enable Banking accepts an
      `http://localhost:3000/...` redirect URL is still to be seen.
- [ ] Privacy and terms addition
- [ ] Create mobile app with the same server/database

Moving off Vercel + Supabase to a server of our own isn't planned; if it ever is, the checklist is
in DEPLOYMENT.md, "Future: moving to a real server".
