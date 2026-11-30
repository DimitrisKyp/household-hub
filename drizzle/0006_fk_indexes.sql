CREATE INDEX "expense_paid_by_user_idx" ON "expense" USING btree ("paid_by_user_id");--> statement-breakpoint
CREATE INDEX "expense_created_by_user_idx" ON "expense" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE INDEX "notification_household_idx" ON "notification" USING btree ("household_id");