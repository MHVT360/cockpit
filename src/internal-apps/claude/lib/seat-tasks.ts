import type { EndReason, RefundReason, SeatTaskKind } from "./charges";
import type { SeatAtRenewal } from "./plan-state";
import { type ClaudeTier, TIER_INFO } from "./plans";

export const SEAT_TASK_TEXT: Record<
  SeatTaskKind,
  { name: string; todo: (tier: ClaudeTier) => string }
> = {
  new_seat: {
    name: "New seat",
    todo: (tier) => `Buy 1 ${TIER_INFO[tier].name} seat and invite the member`,
  },
  upgrade: {
    name: "Standard to Premium",
    todo: () => "Replace the Standard seat with Premium",
  },
  downgrade: {
    name: "Premium to Standard",
    todo: () => "Give the member a Standard seat",
  },
  remove: {
    name: "Remove from Claude",
    todo: () => "Remove the member from the team",
  },
};

const END_REASON_TEXT: Record<EndReason, string> = {
  payment_failed: "Debit failed",
  payment_returned: "Payment was returned",
  cancelled: "Cancelled",
  one_month: "Booked for one period only",
  not_debited: "Not debited",
  left_start: "Left START or changed to alumni",
  ended_by_admin: "Ended by an admin",
  never_set_up: "Seat was never set up",
};

export const reasonText = (reason: NonNullable<SeatAtRenewal["reason"]>) =>
  reason === "downgraded"
    ? "Changes to Standard"
    : reason === "not_confirmed"
      ? "Payment not confirmed yet"
      : END_REASON_TEXT[reason];

export const REFUND_REASON_TEXT: Record<RefundReason, string> = {
  plan_below_not_paid: "Upgrade paid, but not the plan it builds on",
  no_access: "Paid, but could not use it",
  admin_decision: "Decided by an admin",
};
