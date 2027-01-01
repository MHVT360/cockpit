export const planStatuses = ["pending", "setup", "active", "ended"] as const;
/**
 * `pending` waits for the first payment, `setup` is paid and waits for an admin,
 * `active` can be used.
 */
export type PlanStatus = (typeof planStatuses)[number];

export const chargeKinds = ["initial", "upgrade", "renewal"] as const;
export type ChargeKind = (typeof chargeKinds)[number];

export const chargeStatuses = [
  "created",
  "submitted",
  "confirmed",
  "paid_out",
  "failed",
  "cancelled",
  "charged_back",
] as const;
export type ChargeStatus = (typeof chargeStatuses)[number];

export const seatTaskKinds = [
  "new_seat",
  "upgrade",
  "downgrade",
  "remove",
] as const;
export type SeatTaskKind = (typeof seatTaskKinds)[number];
export const seatTaskStatuses = ["open", "done", "cancelled"] as const;

export const endReasons = [
  "payment_failed",
  "payment_returned",
  "cancelled",
  "one_month",
  "not_debited",
  "left_start",
  "ended_by_admin",
  "never_set_up",
] as const;
export type EndReason = (typeof endReasons)[number];

export const refundReasons = [
  "plan_below_not_paid",
  "no_access",
  "admin_decision",
] as const;
export type RefundReason = (typeof refundReasons)[number];
/** `due` waits for an admin, because money leaves START's account. */
export const refundStatuses = ["due", "sent", "failed"] as const;
export type RefundStatus = (typeof refundStatuses)[number];

export const emailKinds = [
  // About a payment.
  "booked",
  "payment_failed",
  "access_ready",
  "task_open",
  "payment_returned",
  "refund_due",
  "refunded",
  // About a plan.
  "renewal_notice",
  "mandate_missing",
  "cancelled",
  "downgraded",
  "paused",
  "plan_ended",
  // For the admins, about all plans.
  "review_due",
  "seat_changes",
] as const;
export type EmailKind = (typeof emailKinds)[number];

const PROGRESS: readonly ChargeStatus[] = [
  "created",
  "submitted",
  "confirmed",
  "paid_out",
];
const LOST: readonly ChargeStatus[] = ["failed", "cancelled", "charged_back"];

export const isPaid = (status: ChargeStatus) =>
  status === "confirmed" || status === "paid_out";
export const isLost = (status: ChargeStatus) => LOST.includes(status);
export const isInFlight = (status: ChargeStatus) =>
  status === "created" || status === "submitted";

/**
 * The status after GoCardless reports `reported`, or null if nothing changes.
 * Reports can arrive twice or in the wrong order, so a payment only moves
 * forward. A confirmed SEPA payment can still fail ("late failure").
 */
export function nextChargeStatus(
  current: ChargeStatus,
  reported: string,
): ChargeStatus | null {
  const next = chargeStatuses.find((status) => status === reported);
  if (!next || isLost(current)) return null;
  if (isLost(next)) return next;
  return PROGRESS.indexOf(next) > PROGRESS.indexOf(current) ? next : null;
}
