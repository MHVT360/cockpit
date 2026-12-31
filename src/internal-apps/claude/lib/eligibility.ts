import type { User } from "@/db/schema/auth";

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
