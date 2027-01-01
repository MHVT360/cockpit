"use server";

import { revalidatePath } from "next/cache";
import { actionClient } from "@/lib/action-client";
import { canAccessApp } from "@/lib/apps/server";
import { writeAuditLog } from "@/lib/audit-log";
import { claudeStore } from "../db/live-store";
import { getMyPlan, getPrices, getSettings } from "../db/queries";
import { requestClaudeEmails } from "../inngest/request-emails";
import { quoteUpgrade } from "../lib/billing";
import {
  NOT_OPEN,
  QUOTE_CHANGED,
  REJECTED,
  upgradeSchema,
} from "../lib/booking";
import { currentDay } from "../lib/clock";
import { upgradeBlocker } from "../lib/eligibility";
import { bookingIsOpen } from "../lib/gocardless-gateway";
import { formatEuro } from "../lib/money";

export const upgradePlanAction = actionClient
  .inputSchema(upgradeSchema)
  .action(async ({ parsedInput, ctx }): Promise<{ error?: string }> => {
    if (!(await canAccessApp("claude")))
      throw new Error("Not authorized to change Claude plans.");
    const { user } = ctx;
    const [settings, prices, plan] = await Promise.all([
      getSettings(),
      getPrices(),
      getMyPlan(user.id),
    ]);
    if (!bookingIsOpen(settings)) return { error: NOT_OPEN };
    const today = currentDay();
    const quote = plan && quoteUpgrade(today, plan.term, settings, prices);
    if (
      !quote ||
      upgradeBlocker(user, plan, today, quote.covers.start) ||
      !user.gocardlessMandateId
    )
      return { error: "This plan cannot be upgraded right now." };
    if (
      quote.covers.start !== parsedInput.coversFrom ||
      quote.amountCents !== parsedInput.amountCents ||
      quote.monthlyCents !== parsedInput.monthlyCents
    )
      return { error: QUOTE_CHANGED };

    const store = claudeStore();
    const chargeId = await store.upgrade(
      user.id,
      {
        amountCents: quote.amountCents,
        covers: quote.covers,
        isDifference: quote.isDifference,
        mandateId: user.gocardlessMandateId,
      },
      parsedInput.term === "once",
    );
    revalidatePath("/claude", "layout");
    if (!chargeId) return {};

    const person = { id: user.id, name: user.name };
    await writeAuditLog({
      category: "claude",
      eventType: "claude.upgrade_booked",
      actor: person,
      subject: person,
      metadata: {
        chargeId,
        amountCents: quote.amountCents,
        term: parsedInput.term,
      },
      description: `Upgrade to Claude Premium, ${formatEuro(quote.amountCents)}`,
    });
    const result = await store.submit(chargeId);
    await requestClaudeEmails();
    return result === "rejected" ? { error: REJECTED } : {};
  });
