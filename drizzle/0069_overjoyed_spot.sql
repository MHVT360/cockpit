CREATE TABLE "claude_charge" (
	"id" text PRIMARY KEY NOT NULL,
	"plan_id" text NOT NULL,
	"kind" text NOT NULL,
	"tier" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"covers_from" date NOT NULL,
	"covers_until" date NOT NULL,
	"is_difference" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'created' NOT NULL,
	"mandate_id" text NOT NULL,
	"gocardless_payment_id" text,
	"consented_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claude_charge_gocardless_payment_id_unique" UNIQUE("gocardless_payment_id"),
	CONSTRAINT "claude_charge_amount_check" CHECK ("claude_charge"."amount_cents" > 0),
	CONSTRAINT "claude_charge_period_check" CHECK ("claude_charge"."covers_until" > "claude_charge"."covers_from")
);
--> statement-breakpoint
CREATE TABLE "claude_email" (
	"id" text PRIMARY KEY NOT NULL,
	"charge_id" text NOT NULL,
	"kind" text NOT NULL,
	"send_on" date NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claude_plan" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"tier" text NOT NULL,
	"term" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"end_reason" text,
	"activated_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claude_seat_task" (
	"id" text PRIMARY KEY NOT NULL,
	"charge_id" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"due_on" date NOT NULL,
	"done_at" timestamp with time zone,
	"done_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claude_seat_task_charge_id_unique" UNIQUE("charge_id")
);
--> statement-breakpoint
ALTER TABLE "claude_settings" ADD COLUMN "debits_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_charge" ADD CONSTRAINT "claude_charge_plan_id_claude_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."claude_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_email" ADD CONSTRAINT "claude_email_charge_id_claude_charge_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."claude_charge"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_plan" ADD CONSTRAINT "claude_plan_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_seat_task" ADD CONSTRAINT "claude_seat_task_charge_id_claude_charge_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."claude_charge"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_seat_task" ADD CONSTRAINT "claude_seat_task_done_by_user_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claude_charge_plan_idx" ON "claude_charge" USING btree ("plan_id");--> statement-breakpoint
CREATE UNIQUE INDEX "claude_charge_once_per_period" ON "claude_charge" USING btree ("plan_id","kind","covers_until") WHERE "claude_charge"."status" NOT IN ('failed', 'cancelled');--> statement-breakpoint
CREATE UNIQUE INDEX "claude_email_once_per_charge" ON "claude_email" USING btree ("charge_id","kind");--> statement-breakpoint
CREATE INDEX "claude_email_unsent_idx" ON "claude_email" USING btree ("send_on") WHERE "claude_email"."sent_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "claude_plan_one_open_per_user" ON "claude_plan" USING btree ("user_id") WHERE "claude_plan"."status" <> 'ended';