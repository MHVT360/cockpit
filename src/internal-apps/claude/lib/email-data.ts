import type { Day } from "./billing";
import type { EndReason } from "./charges";
import type { ClaudeTier } from "./plans";

/** Facts an email needs that are not about one payment. */
export type EmailData = {
  tier?: ClaudeTier;
  amountCents?: number;
  /** First and last day plus one of the month the email is about. */
  coversFrom?: Day;
  coversUntil?: Day;
  debitOn?: Day;
  /** Last day to change the plan. */
  changeBy?: Day;
  /** First day on which the change applies. */
  appliesFrom?: Day;
  endReason?: EndReason;
};
