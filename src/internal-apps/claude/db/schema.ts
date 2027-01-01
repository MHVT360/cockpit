import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "@/db/schema/auth";
import {
  chargeKinds,
  chargeStatuses,
  emailKinds,
  planStatuses,
  seatTaskKinds,
  seatTaskStatuses,
} from "../lib/charges";
import type { CostAssumptions } from "../lib/costs";
import { claudeTerms, claudeTiers } from "../lib/plans";

/**
 * Append-only. A later row for the same date replaces the earlier one, so every
 * change stays visible in the history.
 */
export const claudePrice = pgTable(
  "claude_price",
  {
    id: text("id").primaryKey(),
    effectiveFrom: date("effective_from").notNull(),
    standardCents: integer("standard_cents").notNull(),
    premiumCents: integer("premium_cents").notNull(),
    assumptions: jsonb("assumptions").$type<CostAssumptions>().notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("claude_price_effective_from_idx").on(
      table.effectiveFrom,
      table.createdAt,
    ),
    check(
      "claude_price_positive_check",
      sql`${table.standardCents} > 0 AND ${table.premiumCents} > 0`,
    ),
  ],
);

/** One row. Until it exists, `DEFAULT_SETTINGS` applies. */
export const claudeSettings = pgTable(
  "claude_settings",
  {
    id: text("id").primaryKey().default("default"),
    billingDay: integer("billing_day").notNull(),
    changeCutoffDays: integer("change_cutoff_days").notNull(),
    debitLeadDays: integer("debit_lead_days").notNull(),
    failedDebitFeeCents: integer("failed_debit_fee_cents").notNull(),
    debitsEnabled: boolean("debits_enabled").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    check("claude_settings_single_row_check", sql`${table.id} = 'default'`),
    // Days 29 to 31 do not exist in every month.
    check(
      "claude_settings_billing_day_check",
      sql`${table.billingDay} BETWEEN 1 AND 28`,
    ),
    check(
      "claude_settings_days_check",
      sql`${table.debitLeadDays} >= 1 AND ${table.changeCutoffDays} >= ${table.debitLeadDays} AND ${table.changeCutoffDays} <= 27`,
    ),
    check("claude_settings_fee_check", sql`${table.failedDebitFeeCents} >= 0`),
  ],
);

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull();

export const claudePlan = pgTable(
  "claude_plan",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** What the member may use now. An upgrade changes it once it is set up. */
    tier: text("tier", { enum: claudeTiers }).notNull(),
    term: text("term", { enum: claudeTerms }).notNull(),
    status: text("status", { enum: planStatuses }).notNull().default("pending"),
    endReason: text("end_reason"),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("claude_plan_one_open_per_user")
      .on(table.userId)
      .where(sql`${table.status} <> 'ended'`),
  ],
);

/** One direct debit. Its id is also the GoCardless idempotency key. */
export const claudeCharge = pgTable(
  "claude_charge",
  {
    id: text("id").primaryKey(),
    planId: text("plan_id")
      .notNull()
      .references(() => claudePlan.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: chargeKinds }).notNull(),
    /** The plan this payment buys. */
    tier: text("tier", { enum: claudeTiers }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    coversFrom: date("covers_from").notNull(),
    /** The next billing day, so not covered itself. */
    coversUntil: date("covers_until").notNull(),
    /**
     * True for an upgrade that only pays the difference, so it is worth nothing
     * without the payment for the plan below it.
     */
    isDifference: boolean("is_difference").notNull().default(false),
    status: text("status", { enum: chargeStatuses })
      .notNull()
      .default("created"),
    mandateId: text("mandate_id").notNull(),
    gocardlessPaymentId: text("gocardless_payment_id").unique(),
    /** When the member ticked the box for exactly this amount. */
    consentedAt: timestamp("consented_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("claude_charge_plan_idx").on(table.planId),
    // A second click can never debit the same thing twice.
    uniqueIndex("claude_charge_once_per_period")
      .on(table.planId, table.kind, table.coversUntil)
      .where(sql`${table.status} NOT IN ('failed', 'cancelled')`),
    check("claude_charge_amount_check", sql`${table.amountCents} > 0`),
    check(
      "claude_charge_period_check",
      sql`${table.coversUntil} > ${table.coversFrom}`,
    ),
  ],
);

/** A change an admin makes by hand in Claude. */
export const claudeSeatTask = pgTable("claude_seat_task", {
  id: text("id").primaryKey(),
  chargeId: text("charge_id")
    .notNull()
    .unique()
    .references(() => claudeCharge.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: seatTaskKinds }).notNull(),
  status: text("status", { enum: seatTaskStatuses }).notNull().default("open"),
  /** Not before this day, or START pays for days nobody booked. */
  dueOn: date("due_on").notNull(),
  doneAt: timestamp("done_at", { withTimezone: true }),
  doneBy: text("done_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

/**
 * Emails to send, written together with the change they report. So none is lost
 * when sending fails, and none is sent for a change that was rolled back.
 */
export const claudeEmail = pgTable(
  "claude_email",
  {
    id: text("id").primaryKey(),
    chargeId: text("charge_id")
      .notNull()
      .references(() => claudeCharge.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: emailKinds }).notNull(),
    sendOn: date("send_on").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("claude_email_once_per_charge").on(table.chargeId, table.kind),
    index("claude_email_unsent_idx")
      .on(table.sendOn)
      .where(sql`${table.sentAt} IS NULL`),
  ],
);
