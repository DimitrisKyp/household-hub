# Household Hub TODO

Finished items move to DONE.md.

## Live site

Live at https://nestestia.com on Vercel + Supabase (DEPLOYMENT.md).

- [ ] **AI release (month summary + assistant):** add `GEMINI_API_KEY` (free tier) to Vercel's Production
      environment variables (without a key the AI features stay hidden), then merge the PR to `main`.
      Migration 0010 (`ai_chat_turn`) is already applied to production.
      README, "AI month summary" and "AI assistant".
- [ ] **Statement import release:** apply migration `0011_expense_import_key` to production
      (`expense.import_key`) before merging the PR to `main`.

## Features

- [ ] When the next reminder comes due, check its email arrives (`emailed_at` is set on the
      notification; the cron log's `emailErrors` > 0 means SMTP refused it). An email goes out
      once, in the remind window or on the due date, and only for bills with "Set a reminder" on.
- [ ] If profile pictures from other sites are allowed, add their hosts to `images.remotePatterns`
      in `next.config.mts` (otherwise `next/image` throws an error).
- [ ] Live bank connection for Piraeus and Alpha Bank (read-only, PSD2 account information), on top of
      the statement import: Enable Banking's free "restricted" mode for your own accounts. First check
      both banks are on its list. Consents run out after some months, so it needs a "reconnect" prompt.
- [ ] Create mobile app with the same server/database

Moving off Vercel + Supabase to a server of our own isn't planned; if it ever is, the checklist is
in DEPLOYMENT.md, "Future: moving to a real server".
