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
  /** Day members are told about the next debit, counted back. */
  noticeDays: number;
  /** Day admins check the seats for the next month, counted back. */
  reviewDays: number;
  /** True keeps Claude until the paid month ends when someone leaves START. */
  keepAfterLeaving: boolean;
  /** Nobody is debited and nobody can book while this is false. */
  debitsEnabled: boolean;
  /** False shows the app only to the people who run it. */
  openToMembers: boolean;
};

export const DEFAULT_SETTINGS: ClaudeSettings = {
  billingDay: 1,
  changeCutoffDays: 14,
  debitLeadDays: 12,
  failedDebitFeeCents: 0,
  noticeDays: 17,
  reviewDays: 3,
  keepAfterLeaving: false,
  debitsEnabled: false,
  openToMembers: false,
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
    noticeDays: wholeNumber(1, 28),
    reviewDays: wholeNumber(1, 27),
    keepAfterLeaving: z.boolean(),
    debitsEnabled: z.boolean(),
    openToMembers: z.boolean(),
  })
  .refine(
    (value) => Number(value.noticeDays) >= Number(value.changeCutoffDays),
    {
      path: ["noticeDays"],
      message:
        "Must be at least as many days as the cancellation deadline, so members can still react.",
    },
  )
  .refine((value) => Number(value.reviewDays) <= Number(value.debitLeadDays), {
    path: ["reviewDays"],
    message: "Must not be before the debit.",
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
    noticeDays: Number(values.noticeDays),
    reviewDays: Number(values.reviewDays),
    keepAfterLeaving: values.keepAfterLeaving,
    debitsEnabled: values.debitsEnabled,
    openToMembers: values.openToMembers,
  };
}
