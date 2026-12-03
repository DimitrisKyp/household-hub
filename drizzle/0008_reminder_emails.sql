-- Reminder emails are now tracked per notification (emailed_at), so one that failed is tried again
-- on the next run instead of being lost. Existing rows start as "not emailed": the first run after
-- this emails the unread reminders of the last 48 hours (none had arrived), older ones never.
ALTER TABLE "notification" ADD COLUMN "emailed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "notification_email_pending_idx" ON "notification" USING btree ("created_at") WHERE "notification"."type" = 'reminder' AND "notification"."emailed_at" IS NULL;