CREATE TABLE "claude_invoice" (
	"renews_on" date PRIMARY KEY NOT NULL,
	"amount_cents" integer NOT NULL,
	"saved_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claude_invoice_amount_check" CHECK ("claude_invoice"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "claude_refund" (
	"id" text PRIMARY KEY NOT NULL,
	"charge_id" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'due' NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"gocardless_refund_id" text,
	"sent_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claude_refund_charge_id_unique" UNIQUE("charge_id"),
	CONSTRAINT "claude_refund_gocardless_refund_id_unique" UNIQUE("gocardless_refund_id")
);
--> statement-breakpoint
CREATE TABLE "claude_seat_review" (
	"renews_on" date PRIMARY KEY NOT NULL,
	"standard_seats" integer NOT NULL,
	"premium_seats" integer NOT NULL,
	"done_by" text,
	"done_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "claude_seat_task" DROP CONSTRAINT "claude_seat_task_charge_id_unique";--> statement-breakpoint
DROP INDEX "claude_email_once_per_charge";--> statement-breakpoint
ALTER TABLE "claude_email" ALTER COLUMN "charge_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_seat_task" ALTER COLUMN "charge_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_charge" ADD COLUMN "fee_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_charge" ADD COLUMN "provided" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_email" ADD COLUMN "key" text NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_email" ADD COLUMN "plan_id" text;--> statement-breakpoint
ALTER TABLE "claude_email" ADD COLUMN "data" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_plan" ADD COLUMN "seat" text;--> statement-breakpoint
ALTER TABLE "claude_plan" ADD COLUMN "ends_on" date;--> statement-breakpoint
ALTER TABLE "claude_plan" ADD COLUMN "next_tier" text;--> statement-breakpoint
ALTER TABLE "claude_plan" ADD COLUMN "change_on" date;--> statement-breakpoint
ALTER TABLE "claude_plan" ADD COLUMN "change_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "claude_seat_task" ADD COLUMN "plan_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_settings" ADD COLUMN "notice_days" integer DEFAULT 17 NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_settings" ADD COLUMN "review_days" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_settings" ADD COLUMN "keep_after_leaving" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_settings" ADD COLUMN "open_to_members" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_invoice" ADD CONSTRAINT "claude_invoice_saved_by_user_id_fk" FOREIGN KEY ("saved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_refund" ADD CONSTRAINT "claude_refund_charge_id_claude_charge_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."claude_charge"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_refund" ADD CONSTRAINT "claude_refund_sent_by_user_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_seat_review" ADD CONSTRAINT "claude_seat_review_done_by_user_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_email" ADD CONSTRAINT "claude_email_plan_id_claude_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."claude_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_seat_task" ADD CONSTRAINT "claude_seat_task_plan_id_claude_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."claude_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claude_seat_task_plan_idx" ON "claude_seat_task" USING btree ("plan_id");--> statement-breakpoint
CREATE UNIQUE INDEX "claude_seat_task_once_per_charge" ON "claude_seat_task" USING btree ("charge_id") WHERE "claude_seat_task"."status" <> 'cancelled';--> statement-breakpoint
CREATE UNIQUE INDEX "claude_seat_task_one_open_reduction" ON "claude_seat_task" USING btree ("plan_id","kind") WHERE "claude_seat_task"."charge_id" IS NULL AND "claude_seat_task"."status" = 'open';--> statement-breakpoint
ALTER TABLE "claude_email" ADD CONSTRAINT "claude_email_key_unique" UNIQUE("key");--> statement-breakpoint
ALTER TABLE "claude_settings" ADD CONSTRAINT "claude_settings_reminders_check" CHECK ("claude_settings"."notice_days" BETWEEN "claude_settings"."change_cutoff_days" AND 28 AND "claude_settings"."review_days" BETWEEN 1 AND "claude_settings"."debit_lead_days");