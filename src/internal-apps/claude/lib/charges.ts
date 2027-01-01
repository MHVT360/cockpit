import type { Day } from "./billing";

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

export const seatTaskKinds = ["new_seat", "upgrade"] as const;
export const seatTaskStatuses = ["open", "done", "cancelled"] as const;

export const emailKinds = [
  "booked",
  "payment_failed",
  "access_ready",
  "task_open",
  "payment_returned",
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

export type PlanState = {
  status: PlanStatus;
  charges: {
    id: string;
    kind: ChargeKind;
    status: ChargeStatus;
    coversFrom: Day;
    coversUntil: Day;
    isDifference: boolean;
  }[];
  tasks: {
    id: string;
    chargeId: string;
    status: (typeof seatTaskStatuses)[number];
  }[];
};

export type PlanChanges = {
  status: PlanStatus;
  endReason: "payment_failed" | null;
  newTasks: {
    chargeId: string;
    kind: (typeof seatTaskKinds)[number];
    dueOn: Day;
  }[];
  cancelTaskIds: string[];
  /** Each is sent at most once per charge, so repeating one is harmless. */
  emails: { chargeId: string; kind: EmailKind; sendOn: Day }[];
};

/**
 * What follows from the payments of a plan. START buys a seat only after the
 * payment is confirmed, and drops the task again if the money does not stay.
 */
export function settlePlan(plan: PlanState, today: Day): PlanChanges {
  const changes: PlanChanges = {
    status: plan.status,
    endReason: null,
    newTasks: [],
    cancelTaskIds: [],
    emails: [],
  };
  const taskOf = (chargeId: string) =>
    plan.tasks.find((task) => task.chargeId === chargeId);

  for (const charge of plan.charges) {
    if (charge.kind === "renewal") continue;
    const task = taskOf(charge.id);
    if (isLost(charge.status)) {
      changes.emails.push({
        chargeId: charge.id,
        kind: "payment_failed",
        sendOn: today,
      });
      if (task?.status === "done") {
        // The seat is already bought: a person has to decide what happens.
        changes.emails.push({
          chargeId: charge.id,
          kind: "payment_returned",
          sendOn: today,
        });
        continue;
      }
      if (task?.status === "open") changes.cancelTaskIds.push(task.id);
      if (charge.kind === "initial" && plan.status !== "ended") {
        changes.status = "ended";
        changes.endReason = "payment_failed";
      }
      continue;
    }
    if (!isPaid(charge.status) || plan.status === "ended") continue;
    if (charge.kind === "initial" && plan.status === "pending")
      changes.status = "setup";
    const basePaid =
      !charge.isDifference ||
      plan.charges.some(
        (other) =>
          other.kind !== "upgrade" &&
          other.coversUntil === charge.coversUntil &&
          isPaid(other.status),
      );
    if (!task && basePaid) {
      const dueOn = charge.coversFrom > today ? charge.coversFrom : today;
      changes.newTasks.push({
        chargeId: charge.id,
        kind: charge.kind === "initial" ? "new_seat" : "upgrade",
        dueOn,
      });
      changes.emails.push({
        chargeId: charge.id,
        kind: "task_open",
        sendOn: dueOn,
      });
    }
  }
  return changes;
}
