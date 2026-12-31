ALTER TYPE "public"."access_grant" ADD VALUE 'claude_admin';--> statement-breakpoint
CREATE TABLE "claude_price" (
	"id" text PRIMARY KEY NOT NULL,
	"effective_from" date NOT NULL,
	"standard_cents" integer NOT NULL,
	"premium_cents" integer NOT NULL,
	"assumptions" jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claude_price_positive_check" CHECK ("claude_price"."standard_cents" > 0 AND "claude_price"."premium_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "claude_settings" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"billing_day" integer NOT NULL,
	"change_cutoff_days" integer NOT NULL,
	"debit_lead_days" integer NOT NULL,
	"failed_debit_fee_cents" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claude_settings_single_row_check" CHECK ("claude_settings"."id" = 'default'),
	CONSTRAINT "claude_settings_billing_day_check" CHECK ("claude_settings"."billing_day" BETWEEN 1 AND 28),
	CONSTRAINT "claude_settings_days_check" CHECK ("claude_settings"."debit_lead_days" >= 1 AND "claude_settings"."change_cutoff_days" >= "claude_settings"."debit_lead_days" AND "claude_settings"."change_cutoff_days" <= 27),
	CONSTRAINT "claude_settings_fee_check" CHECK ("claude_settings"."failed_debit_fee_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "claude_price" ADD CONSTRAINT "claude_price_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claude_price_effective_from_idx" ON "claude_price" USING btree ("effective_from","created_at");