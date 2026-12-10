CREATE TABLE "bank_credential" (
	"household_id" uuid PRIMARY KEY NOT NULL,
	"app_id" varchar(100) NOT NULL,
	"app_name" varchar(200) NOT NULL,
	"private_key_encrypted" text NOT NULL,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bank_credential" ADD CONSTRAINT "bank_credential_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_credential" ADD CONSTRAINT "bank_credential_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;