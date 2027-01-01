"use server";

import { revalidatePath } from "next/cache";
import { actionClient } from "@/lib/action-client";
import { canAccessApp } from "@/lib/apps/server";
import { writeAuditLog } from "@/lib/audit-log";
import { claudeStore } from "../db/live-store";
import { getPrices, getSettings } from "../db/queries";
import { requestClaudeEmails } from "../inngest/request-emails";
import { quoteBooking } from "../lib/billing";
import {
  bookingSchema,
  NOT_OPEN,
  QUOTE_CHANGED,
  REJECTED,
} from "../lib/booking";
import { currentDay } from "../lib/clock";
import { bookingBlocker } from "../lib/eligibility";
import { bookingIsOpen } from "../lib/gocardless-gateway";
import { formatEuro } from "../lib/money";
import { TIER_INFO } from "../lib/plans";

export const bookPlanAction = actionClient
  .inputSchema(bookingSchema)
  .action(async ({ parsedInput, ctx }): Promise<{ error?: string }> => {
    if (!(await canAccessApp("claude")))
      throw new Error("Not authorized to book Claude.");
    const { user } = ctx;
    const [settings, prices] = await Promise.all([getSettings(), getPrices()]);
    if (!bookingIsOpen(settings)) return { error: NOT_OPEN };
    if (bookingBlocker(user) || !user.gocardlessMandateId)
      return { error: "You need an active membership and a direct debit." };

    const { tier, term } = parsedInput;
    const quote = quoteBooking(currentDay(), settings, prices);
    const price = quote?.prices[tier];
    if (
      !quote ||
      !price ||
      quote.covers.start !== parsedInput.coversFrom ||
      price.firstCents !== parsedInput.firstCents ||
      price.monthlyCents !== parsedInput.monthlyCents
    )
      return { error: QUOTE_CHANGED };

    const store = claudeStore();
    const chargeId = await store.book({
      userId: user.id,
      term,
      charge: {
        tier,
        amountCents: price.firstCents,
        covers: quote.covers,
        mandateId: user.gocardlessMandateId,
      },
    });
    revalidatePath("/claude", "layout");
    // A second click: the first one already booked the plan.
    if (!chargeId) return {};

    const person = { id: user.id, name: user.name };
    await writeAuditLog({
      category: "claude",
      eventType: "claude.booked",
      actor: person,
      subject: person,
      metadata: { chargeId, tier, term, amountCents: price.firstCents },
      description: `Claude ${TIER_INFO[tier].name}, ${formatEuro(price.firstCents)}`,
    });
    const result = await store.submit(chargeId);
    await requestClaudeEmails();
    return result === "rejected" ? { error: REJECTED } : {};
  });
