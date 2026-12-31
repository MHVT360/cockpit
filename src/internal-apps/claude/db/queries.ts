import "server-only";

import { desc, eq } from "drizzle-orm";
import { cache } from "react";
import db from "@/db";
import { user } from "@/db/schema/auth";
import { type ClaudeSettings, DEFAULT_SETTINGS } from "../lib/settings";
import { claudePrice, claudeSettings } from "./schema";

/** Newest change first, which is the order `priceOn` relies on. */
export const getPrices = cache(async () =>
  db
    .select({
      id: claudePrice.id,
      effectiveFrom: claudePrice.effectiveFrom,
      standardCents: claudePrice.standardCents,
      premiumCents: claudePrice.premiumCents,
      assumptions: claudePrice.assumptions,
      createdAt: claudePrice.createdAt,
      createdByName: user.name,
    })
    .from(claudePrice)
    .leftJoin(user, eq(user.id, claudePrice.createdBy))
    .orderBy(desc(claudePrice.createdAt), desc(claudePrice.id)),
);

export const getSettings = cache(async (): Promise<ClaudeSettings> => {
  const [row] = await db
    .select({
      billingDay: claudeSettings.billingDay,
      changeCutoffDays: claudeSettings.changeCutoffDays,
      debitLeadDays: claudeSettings.debitLeadDays,
      failedDebitFeeCents: claudeSettings.failedDebitFeeCents,
    })
    .from(claudeSettings)
    .limit(1);
  return row ?? DEFAULT_SETTINGS;
});
