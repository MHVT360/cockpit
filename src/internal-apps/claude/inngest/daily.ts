import "server-only";

import { events, inngest } from "@/lib/inngest";
import { claudeStore } from "../db/live-store";
import { getPrices, getSettings } from "../db/queries";

type Run = <T>(id: string, work: () => Promise<T>) => Promise<T>;

/**
 * Everything that happens without a click: asks GoCardless about open payments
 * in case a report got lost, debits the next month, ends plans and reminds the
 * admins. Running it again on the same day changes nothing.
 */
export async function runDailyCheck(run: Run) {
  const results: Record<string, string> = {};
  const attempt = async (id: string, work: () => Promise<string>) => {
    results[id] = await run(id, async () => {
      try {
        return await work();
      } catch (error) {
        // The next run tries again. The other members still get their turn.
        console.error(`[claude] daily check failed at ${id}`, error);
        return "error";
      }
    });
  };

  const charges = await run("find-open-charges", async () => {
    const { debitsEnabled } = await getSettings();
    const open = await claudeStore().openCharges();
    // Without a payment id a check would create the debit.
    return open.filter((charge) => debitsEnabled || charge.gocardlessPaymentId);
  });
  for (const charge of charges)
    await attempt(`check-${charge.id}`, () => claudeStore().syncCharge(charge));

  const plans = await run("find-plans", () => claudeStore().openPlanIds());
  for (const planId of plans)
    await attempt(`advance-${planId}`, async () => {
      const store = claudeStore();
      const chargeId = await store.advancePlan(
        planId,
        await getSettings(),
        await getPrices(),
      );
      // If this fails, tomorrow's check finds the charge and sends it again.
      return chargeId ? store.submit(chargeId) : "unchanged";
    });

  await attempt("remind-review", async () =>
    (await claudeStore().remindReview(await getSettings()))
      ? "reminded"
      : "unchanged",
  );
  return results;
}

export const claudeDailyCheck = inngest.createFunction(
  {
    id: "claude-daily-check",
    name: "Claude plans and payments (daily)",
    triggers: [{ cron: "TZ=Europe/Berlin 0 7 * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    const results = await runDailyCheck(
      // Every result here is plain JSON, so it survives being stored.
      (id, work) => step.run(id, work) as ReturnType<typeof work>,
    );
    await step.sendEvent("send-emails", {
      name: events.claudeEmailsDue.name,
      data: {},
    });
    return results;
  },
);
