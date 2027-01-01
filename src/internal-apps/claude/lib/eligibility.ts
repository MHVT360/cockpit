import type { User } from "@/db/schema/auth";
import type { Day } from "./billing";
import {
  type ChargeKind,
  type ChargeStatus,
  isLost,
  isPaid,
  type PlanStatus,
} from "./charges";
import type { ClaudeTier } from "./plans";

type Booker = Pick<
  User,
  "status" | "legalMembershipState" | "gocardlessMandateId"
>;

export type BookingBlocker = "not_a_member" | "no_mandate";

/** Why this person cannot book, or null. Every reason is shown to them. */
export function bookingBlocker(user: Booker): BookingBlocker | null {
  if (
    (user.status !== "member" && user.status !== "supporting_alumni") ||
    user.legalMembershipState !== "active_member"
  )
    return "not_a_member";
  return user.gocardlessMandateId ? null : "no_mandate";
}

export type UpgradeBlocker =
  | BookingBlocker
  | "not_active"
  | "already_premium"
  | "upgrade_running"
  | "not_paid";

/** Why this plan cannot be upgraded today, or null. */
export function upgradeBlocker(
  user: Booker,
  plan: {
    status: PlanStatus;
    tier: ClaudeTier;
    charges: {
      kind: ChargeKind;
      status: ChargeStatus;
      coversFrom: Day;
      coversUntil: Day;
    }[];
  },
  today: Day,
): UpgradeBlocker | null {
  const blocker = bookingBlocker(user);
  if (blocker) return blocker;
  if (plan.status !== "active") return "not_active";
  if (plan.tier === "premium") return "already_premium";
  if (
    plan.charges.some(
      ({ kind, status }) => kind === "upgrade" && !isLost(status),
    )
  )
    return "upgrade_running";
  // The difference only makes sense on top of a paid Standard plan.
  const paidToday = plan.charges.some(
    (charge) =>
      isPaid(charge.status) &&
      charge.coversFrom <= today &&
      today < charge.coversUntil,
  );
  return paidToday ? null : "not_paid";
}
