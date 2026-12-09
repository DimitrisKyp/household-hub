-- "Ask about your household", the AI chat on Insights (lib/household-chat.ts): one row per question
-- asked, for the household's daily limit and a record of the tokens used. The conversation isn't kept.
CREATE TABLE "ai_chat_turn" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"user_id" text,
	"model" varchar(64) NOT NULL,
	"steps" integer NOT NULL,
	"tool_calls" integer NOT NULL,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_chat_turn" ADD CONSTRAINT "ai_chat_turn_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_chat_turn" ADD CONSTRAINT "ai_chat_turn_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_chat_turn_household_idx" ON "ai_chat_turn" USING btree ("household_id","created_at");