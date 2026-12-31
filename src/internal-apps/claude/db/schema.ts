import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "@/db/schema/auth";
import type { CostAssumptions } from "../lib/costs";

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
