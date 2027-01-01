import { z } from "zod";
import { parseEuro } from "./money";

export type ClaudeSettings = {
  /** Day of the month on which Claude renews all seats. */
  billingDay: number;
  /** Last day to cancel or downgrade, counted back from the billing day. */
  changeCutoffDays: number;
  /** Day the next month is debited, counted back from the billing day. */
  debitLeadDays: number;
  failedDebitFeeCents: number;
  /** Nobody is debited and nobody can book while this is false. */
  debitsEnabled: boolean;
};

export const DEFAULT_SETTINGS: ClaudeSettings = {
  billingDay: 1,
  changeCutoffDays: 14,
  debitLeadDays: 12,
  failedDebitFeeCents: 0,
  debitsEnabled: false,
};

const wholeNumber = (min: number, max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, "Enter a whole number.")
    .refine((value) => Number(value) >= min && Number(value) <= max, {
      message: `Enter a number from ${min} to ${max}.`,
    });

export const settingsFormSchema = z
  .object({
    billingDay: wholeNumber(1, 28),
    changeCutoffDays: wholeNumber(1, 27),
    debitLeadDays: wholeNumber(1, 27),
    failedDebitFee: z.string().refine((value) => parseEuro(value) !== null, {
      message: "Enter an amount, like 5,00.",
    }),
    debitsEnabled: z.boolean(),
  })
  .refine(
    (value) => Number(value.changeCutoffDays) >= Number(value.debitLeadDays),
    {
      path: ["changeCutoffDays"],
      message:
        "Must be at least as many days as the debit, so nobody is debited after cancelling in time.",
    },
  );

export type SettingsFormValues = z.infer<typeof settingsFormSchema>;

export function settingsFromForm(values: SettingsFormValues): ClaudeSettings {
  return {
    billingDay: Number(values.billingDay),
    changeCutoffDays: Number(values.changeCutoffDays),
    debitLeadDays: Number(values.debitLeadDays),
    failedDebitFeeCents: parseEuro(values.failedDebitFee) ?? 0,
    debitsEnabled: values.debitsEnabled,
  };
}
