"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionClient } from "@/lib/action-client";
import { canAccessApp } from "@/lib/apps/server";
import { writeAuditLog } from "@/lib/audit-log";
import { claudeStore } from "../db/live-store";
import { getPrices, getSettings } from "../db/queries";
import { requestClaudeEmails } from "../inngest/request-emails";
import { formatDay } from "../lib/billing";
import {
  NOT_OPEN,
  planChangeSchema,
  QUOTE_CHANGED,
  REJECTED,
} from "../lib/booking";
import { bookingBlocker } from "../lib/eligibility";
import { bookingIsOpen } from "../lib/gocardless-gateway";
import { formatEuro } from "../lib/money";

async function assertAccess() {
  if (!(await canAccessApp("claude")))
    throw new Error("Not authorized to change Claude plans.");
}

/** Cancels or downgrades at the end of a paid month. */
export const changePlanAction = actionClient
  .inputSchema(planChangeSchema)
  .action(async ({ parsedInput, ctx }): Promise<{ error?: string }> => {
    await assertAccess();
    const { change, day } = parsedInput;
    const done = await claudeStore().planChange(
      ctx.user.id,
      change,
      await getSettings(),
      day,
    );
    revalidatePath("/claude", "layout");
    // The page may have been open past the deadline.
    if (!done)
      return { error: "Your plan has changed. Please check the date again." };
    const person = { id: ctx.user.id, name: ctx.user.name };
    await writeAuditLog({
      category: "claude",
      eventType: change === "cancel" ? "claude.cancelled" : "claude.downgraded",
      actor: person,
      subject: person,
      metadata: { from: day },
      description: `${change === "cancel" ? "Claude cancelled" : "Downgrade to Claude Standard"}, from ${formatDay(day)}`,
    });
    await requestClaudeEmails();
    return {};
  });

/** Takes a planned cancellation or downgrade back. */
export const keepPlanAction = actionClient.action(
  async ({ ctx }): Promise<{ error?: string }> => {
    await assertAccess();
    const kept = await claudeStore().keepPlan(ctx.user.id, await getSettings());
    revalidatePath("/claude", "layout");
    if (!kept) return { error: "This can no longer be taken back." };
    const person = { id: ctx.user.id, name: ctx.user.name };
    await writeAuditLog({
      category: "claude",
      eventType: "claude.change_taken_back",
      actor: person,
      subject: person,
      description: "Claude plan stays as it is",
    });
    return {};
  },
);

/** Debits the next month again after the bank did not pay. */
export const retryRenewalAction = actionClient
  .inputSchema(z.object({ amountCents: z.number().int() }))
  .action(async ({ parsedInput, ctx }): Promise<{ error?: string }> => {
    await assertAccess();
    const { user } = ctx;
    const [settings, prices] = await Promise.all([getSettings(), getPrices()]);
    if (!bookingIsOpen(settings)) return { error: NOT_OPEN };
    if (bookingBlocker(user) || !user.gocardlessMandateId)
      return { error: "You need an active membership and a direct debit." };
    const store = claudeStore();
    const chargeId = await store.retryRenewal(user.id, {
      mandateId: user.gocardlessMandateId,
      settings,
      prices,
      amountCents: parsedInput.amountCents,
    });
    revalidatePath("/claude", "layout");
    if (!chargeId) return { error: QUOTE_CHANGED };
    const person = { id: user.id, name: user.name };
    await writeAuditLog({
      category: "claude",
      eventType: "claude.renewal_retried",
      actor: person,
      subject: person,
      metadata: { chargeId, amountCents: parsedInput.amountCents },
      description: `Second try for the Claude debit, ${formatEuro(parsedInput.amountCents)}`,
    });
    const result = await store.submit(chargeId);
    await requestClaudeEmails();
    return result === "rejected" ? { error: REJECTED } : {};
  });
