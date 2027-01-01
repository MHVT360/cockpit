import "server-only";

import { events, inngest } from "@/lib/inngest";
import { claudeStore } from "../db/live-store";
import { getSettings } from "../db/queries";

/**
 * GoCardless reports each change by webhook. This asks once a day as well, so a
 * lost report cannot leave a member waiting for access.
 */
export const syncClaudePayments = inngest.createFunction(
  {
    id: "claude-sync-payments",
    name: "Claude payment check (daily)",
    triggers: [{ cron: "TZ=Europe/Berlin 0 7 * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    const charges = await step.run("find-open-charges", async () => {
      const { debitsEnabled } = await getSettings();
      const open = await claudeStore().openCharges();
      // Without a payment id a check would create the debit.
      return open.filter(
        (charge) => debitsEnabled || charge.gocardlessPaymentId,
      );
    });
    const results: Record<string, string> = {};
    for (const charge of charges)
      results[charge.id] = await step.run(`check-${charge.id}`, async () => {
        try {
          return await claudeStore().syncCharge(charge);
        } catch (error) {
          // The next run tries again. The other payments still get checked.
          console.error(`[claude] could not check ${charge.id}`, error);
          return "error";
        }
      });
    await step.sendEvent("send-emails", {
      name: events.claudeEmailsDue.name,
      data: {},
    });
    return results;
  },
);
