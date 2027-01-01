import { z } from "zod";
import type { Day } from "./billing";
import { debitFeeEur } from "./costs";
import { parseEuro } from "./money";

export const invoiceSchema = z.object({
  renewsOn: z.iso.date(),
  amount: z.string().refine((value) => (parseEuro(value) ?? 0) > 0, {
    message: "Enter an amount, like 210,50.",
  }),
});

/**
 * What is left of the members' payments for a month after the GoCardless fees,
 * including 19 % VAT, and Claude's invoice. `end` is the next billing day.
 */
export function invoiceResult(
  invoiceCents: number,
  end: Day,
  payments: readonly { coversUntil: Day; amountCents: number }[],
) {
  let paidCents = 0;
  let feeCents = 0;
  for (const payment of payments) {
    if (payment.coversUntil !== end) continue;
    paidCents += payment.amountCents;
    feeCents += debitFeeEur(payment.amountCents) * 1.19 * 100;
  }
  return {
    paidCents,
    resultCents: paidCents - Math.ceil(feeCents) - invoiceCents,
  };
}
