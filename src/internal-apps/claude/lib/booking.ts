import { z } from "zod";
import { claudeTerms, claudeTiers } from "./plans";

/**
 * The amounts and dates the member saw when they agreed. The server works them
 * out again and books only if they are still the same.
 */
export const bookingSchema = z.object({
  tier: z.enum(claudeTiers),
  term: z.enum(claudeTerms),
  coversFrom: z.iso.date(),
  firstCents: z.number().int(),
  monthlyCents: z.number().int(),
  agreed: z.boolean().refine((agreed) => agreed, "Tick the box to continue."),
});

export const upgradeSchema = z.object({
  coversFrom: z.iso.date(),
  amountCents: z.number().int(),
  monthlyCents: z.number().int(),
  term: z.enum(claudeTerms),
});

/** A cancellation or downgrade and the day it applies from. */
export const planChangeSchema = z.object({
  change: z.enum(["cancel", "downgrade"]),
  day: z.iso.date(),
});

export const QUOTE_CHANGED =
  "The price or dates have changed. Please check them again.";
export const NOT_OPEN = "Booking is not open right now. Nothing was debited.";
export const REJECTED =
  "GoCardless did not accept the debit. Nothing was debited. Please check your direct debit under Membership.";
