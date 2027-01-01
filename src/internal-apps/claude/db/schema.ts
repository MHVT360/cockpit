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
  endReasons,
  planStatuses,
  refundReasons,
  refundStatuses,
  seatTaskKinds,
  seatTaskStatuses,
} from "../lib/charges";
import type { CostAssumptions } from "../lib/costs";
import type { EmailData } from "../lib/email-data";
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
    /** Members are told about the next debit this many days before it covers. */
    noticeDays: integer("notice_days").notNull().default(17),
    /** Admins check the seats this many days before Claude renews. */
    reviewDays: integer("review_days").notNull().default(3),
    keepAfterLeaving: boolean("keep_after_leaving").notNull().default(false),
    debitsEnabled: boolean("debits_enabled").notNull().default(false),
    openToMembers: boolean("open_to_members").notNull().default(false),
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
    check(
      "claude_settings_reminders_check",
      sql`${table.noticeDays} BETWEEN ${table.changeCutoffDays} AND 28 AND ${table.reviewDays} BETWEEN 1 AND ${table.debitLeadDays}`,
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
    /** What the member has in Claude right now. Only admins change that. */
    seat: text("seat", { enum: claudeTiers }),
    /** First day without the plan, once it is clear that it ends. */
    endsOn: date("ends_on"),
    endReason: text("end_reason", { enum: endReasons }),
    /** A planned downgrade: the plan from `changeOn` on. */
    nextTier: text("next_tier", { enum: claudeTiers }),
    changeOn: date("change_on"),
    /** When the member asked for the planned end or downgrade. */
    changeRequestedAt: timestamp("change_requested_at", { withTimezone: true }),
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
    /** Part of `amountCents`: the fee for a returned debit before this one. */
    feeCents: integer("fee_cents").notNull().default(0),
    /** The member could use what this pays for. */
    provided: boolean("provided").notNull().default(false),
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
export const claudeSeatTask = pgTable(
  "claude_seat_task",
  {
    id: text("id").primaryKey(),
    planId: text("plan_id")
      .notNull()
      .references(() => claudePlan.id, { onDelete: "cascade" }),
    /** The payment a seat is bought for. Empty when a seat becomes smaller. */
    chargeId: text("charge_id").references(() => claudeCharge.id, {
      onDelete: "cascade",
    }),
    kind: text("kind", { enum: seatTaskKinds }).notNull(),
    status: text("status", { enum: seatTaskStatuses })
      .notNull()
      .default("open"),
    /** Not before this day, or START pays for days nobody booked. */
    dueOn: date("due_on").notNull(),
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneBy: text("done_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [
    index("claude_seat_task_plan_idx").on(table.planId),
    uniqueIndex("claude_seat_task_once_per_charge")
      .on(table.chargeId)
      .where(sql`${table.status} <> 'cancelled'`),
    uniqueIndex("claude_seat_task_one_open_reduction")
      .on(table.planId, table.kind)
      .where(sql`${table.chargeId} IS NULL AND ${table.status} = 'open'`),
  ],
);

/** Money that goes back to a member. Always the whole payment. */
export const claudeRefund = pgTable("claude_refund", {
  id: text("id").primaryKey(),
  chargeId: text("charge_id")
    .notNull()
    .unique()
    .references(() => claudeCharge.id, { onDelete: "cascade" }),
  amountCents: integer("amount_cents").notNull(),
  reason: text("reason", { enum: refundReasons }).notNull(),
  status: text("status", { enum: refundStatuses }).notNull().default("due"),
  /** Counts up when a refund came back, so the next try gets its own key. */
  attempt: integer("attempt").notNull().default(1),
  gocardlessRefundId: text("gocardless_refund_id").unique(),
  sentBy: text("sent_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** The seat count an admin set in Claude before a renewal. One per month. */
export const claudeSeatReview = pgTable("claude_seat_review", {
  renewsOn: date("renews_on").primaryKey(),
  standardSeats: integer("standard_seats").notNull(),
  premiumSeats: integer("premium_seats").notNull(),
  doneBy: text("done_by").references(() => user.id, { onDelete: "set null" }),
  doneAt: timestamp("done_at", { withTimezone: true }).defaultNow().notNull(),
});

/** What Claude really charged START for the month from `renewsOn` on. */
export const claudeInvoice = pgTable(
  "claude_invoice",
  {
    renewsOn: date("renews_on").primaryKey(),
    amountCents: integer("amount_cents").notNull(),
    savedBy: text("saved_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check("claude_invoice_amount_check", sql`${table.amountCents} > 0`),
  ],
);

/**
 * Emails to send, written together with the change they report. So none is lost
 * when sending fails, and none is sent for a change that was rolled back.
 */
export const claudeEmail = pgTable(
  "claude_email",
  {
    id: text("id").primaryKey(),
    /** What the email is about. Twice the same key means the same email. */
    key: text("key").notNull().unique(),
    /** Both empty for emails to the admins about all plans. */
    planId: text("plan_id").references(() => claudePlan.id, {
      onDelete: "cascade",
    }),
    chargeId: text("charge_id").references(() => claudeCharge.id, {
      onDelete: "cascade",
    }),
    kind: text("kind", { enum: emailKinds }).notNull(),
    data: jsonb("data").$type<EmailData>().notNull().default({}),
    sendOn: date("send_on").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    index("claude_email_unsent_idx")
      .on(table.sendOn)
      .where(sql`${table.sentAt} IS NULL`),
  ],
);
