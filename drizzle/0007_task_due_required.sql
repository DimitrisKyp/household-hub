-- Every task now has a due date. Tasks saved without one ("whenever") are given today's date in
-- their household's timezone first, or SET NOT NULL below would fail.
UPDATE "task" SET "due_on" = (now() AT TIME ZONE "household"."timezone")::date
FROM "household"
WHERE "household"."id" = "task"."household_id" AND "task"."due_on" IS NULL;--> statement-breakpoint
ALTER TABLE "task" DROP CONSTRAINT "task_repeat_chk";--> statement-breakpoint
ALTER TABLE "task" ALTER COLUMN "due_on" SET NOT NULL;
