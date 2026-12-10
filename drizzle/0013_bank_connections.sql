CREATE TABLE "bank_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"uid" text NOT NULL,
	"account_key" varchar(128) NOT NULL,
	"name" varchar(120) NOT NULL,
	"masked_iban" varchar(40),
	"currency" varchar(3) DEFAULT 'EUR' NOT NULL,
	"balance" numeric(12, 2),
	"balance_at" timestamp with time zone,
	"synced_through" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_connection" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"session_id" text NOT NULL,
	"bank_name" varchar(120) NOT NULL,
	"bank_country" varchar(2) NOT NULL,
	"valid_until" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"created_by_user_id" text,
	"last_synced_at" timestamp with time zone,
	"last_error" varchar(120),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_connection_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
CREATE TABLE "bank_transaction" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"key" varchar(64) NOT NULL,
	"booked_on" date NOT NULL,
	"description" varchar(500) NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"handled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_transaction_amount_chk" CHECK ("bank_transaction"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "bank_account" ADD CONSTRAINT "bank_account_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_account" ADD CONSTRAINT "bank_account_connection_id_bank_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."bank_connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_connection" ADD CONSTRAINT "bank_connection_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_connection" ADD CONSTRAINT "bank_connection_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_transaction" ADD CONSTRAINT "bank_transaction_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_transaction" ADD CONSTRAINT "bank_transaction_account_id_bank_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."bank_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bank_account_household_key_uq" ON "bank_account" USING btree ("household_id","account_key");--> statement-breakpoint
CREATE INDEX "bank_account_connection_idx" ON "bank_account" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "bank_connection_household_idx" ON "bank_connection" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "bank_connection_created_by_user_idx" ON "bank_connection" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_transaction_household_key_uq" ON "bank_transaction" USING btree ("household_id","key");--> statement-breakpoint
CREATE INDEX "bank_transaction_pending_idx" ON "bank_transaction" USING btree ("household_id","booked_on") WHERE "bank_transaction"."handled_at" is null;--> statement-breakpoint
CREATE INDEX "bank_transaction_account_idx" ON "bank_transaction" USING btree ("account_id");