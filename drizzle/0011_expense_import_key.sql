ALTER TABLE "expense" ADD COLUMN "import_key" varchar(64);--> statement-breakpoint
CREATE UNIQUE INDEX "expense_household_import_key_idx" ON "expense" USING btree ("household_id","import_key");