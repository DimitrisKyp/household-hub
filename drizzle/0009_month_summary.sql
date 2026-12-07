-- AI month summaries on the Insights page (lib/month-summary.ts): every one written is kept, for the
-- newest per month and language, the daily limit, and a record of the tokens used.
CREATE TABLE "month_summary" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"month" date NOT NULL,
	"locale" varchar(5) NOT NULL,
	"content" jsonb NOT NULL,
	"data_hash" varchar(64) NOT NULL,
	"model" varchar(64) NOT NULL,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "month_summary" ADD CONSTRAINT "month_summary_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "month_summary" ADD CONSTRAINT "month_summary_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "month_summary_lookup_idx" ON "month_summary" USING btree ("household_id","month","locale","created_at");