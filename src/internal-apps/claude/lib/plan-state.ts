import {
  addDays,
  type Day,
  nextBillingDay,
  type Period,
  periodContaining,
  priceOn,
  prorate,
  type TierPrices,
} from "./billing";
import {
  type ChargeKind,
  type ChargeStatus,
  type EndReason,
  isInFlight,
  isLost,
  isPaid,
  type PlanStatus,
  type RefundReason,
  type SeatTaskKind,
  type seatTaskStatuses,
} from "./charges";
import type { ClaudeTerm, ClaudeTier } from "./plans";
import type { ClaudeSettings } from "./settings";

export type PlanCharge = {
  id: string;
  kind: ChargeKind;
  tier: ClaudeTier;
  status: ChargeStatus;
  coversFrom: Day;
  coversUntil: Day;
  isDifference: boolean;
  /** The member could use what this payment buys, so START paid for it too. */
  provided: boolean;
  hasRefund: boolean;
};

export type PlanState = {
  status: PlanStatus;
  tier: ClaudeTier;
  /** What the member has in Claude right now. Only admins change that. */
  seat: ClaudeTier | null;
  term: ClaudeTerm;
  /** First day without the plan, once it is clear that it ends. */
  endsOn: Day | null;
  endReason: EndReason | null;
  /** The plan from `changeOn` on, when a downgrade is planned. */
  nextTier: ClaudeTier | null;
  changeOn: Day | null;
  charges: PlanCharge[];
  tasks: {
    id: string;
    chargeId: string | null;
    kind: SeatTaskKind;
    status: (typeof seatTaskStatuses)[number];
  }[];
};

/** Money that buys a plan by itself, unlike the difference for an upgrade. */
const isBase = (charge: PlanCharge) => !charge.isDifference;
const isLive = (charge: PlanCharge) =>
  !isLost(charge.status) || charge.provided;
/** Paid. Or returned after use: START has already paid Claude for that month. */
const counts = (charge: PlanCharge) => isPaid(charge.status) || charge.provided;
const covers = (charge: PlanCharge, day: Day) =>
  charge.coversFrom <= day && day < charge.coversUntil;

/** What is paid for on `day`, or null. */
export function paidTierOn(
  charges: readonly PlanCharge[],
  day: Day,
): ClaudeTier | null {
  const paid = charges.filter(
    (charge) => counts(charge) && covers(charge, day),
  );
  if (!paid.some(isBase)) return null;
  return paid.some((charge) => charge.tier === "premium")
    ? "premium"
    : "standard";
}

/** First day for which nothing is paid or being debited. */
export function paidThrough(charges: readonly PlanCharge[]): Day | null {
  return charges
    .filter((charge) => isBase(charge) && isLive(charge))
    .reduce<Day | null>(
      (latest, { coversUntil }) =>
        latest === null || coversUntil > latest ? coversUntil : latest,
      null,
    );
}

/** The renewal for the month after `start` that the bank did not pay. */
export function failedRenewal(plan: Pick<PlanState, "charges">) {
  const start = paidThrough(plan.charges);
  return plan.charges.find(
    (charge) =>
      charge.kind === "renewal" &&
      !isLive(charge) &&
      charge.coversFrom === start,
  );
}

export type Renewal = { covers: Period; tier: ClaudeTier };

/** What a plan debits next if nobody changes anything, or null if it ends. */
export function nextRenewal(
  plan: PlanState,
  billingDay: number,
): Renewal | null {
  const start = paidThrough(plan.charges);
  if (
    !start ||
    plan.status === "ended" ||
    plan.term === "once" ||
    (plan.endsOn && plan.endsOn <= start)
  )
    return null;
  const upgraded = plan.charges.some(
    (charge) =>
      charge.kind === "upgrade" &&
      isLive(charge) &&
      charge.coversUntil === start,
  );
  const tier =
    plan.nextTier && plan.changeOn && plan.changeOn <= start
      ? plan.nextTier
      : upgraded
        ? "premium"
        : plan.tier;
  return { covers: { start, end: nextBillingDay(start, billingDay) }, tier };
}

/** A whole month, or less if the billing day was moved. */
export function renewalPrice(
  renewal: Renewal,
  billingDay: number,
  prices: readonly TierPrices[],
): number | null {
  const { start } = renewal.covers;
  const price = priceOn(prices, start);
  if (!price) return null;
  return prorate(
    renewal.tier === "premium" ? price.premiumCents : price.standardCents,
    start,
    periodContaining(start, billingDay),
  );
}

/**
 * First day a cancellation or downgrade applies from if the member asks today.
 * Whoever booked after the deadline can still change their mind until the debit.
 */
export function changeDay(
  plan: Pick<PlanState, "charges">,
  settings: ClaudeSettings,
  today: Day,
): Day | null {
  const through = paidThrough(plan.charges);
  if (!through) return null;
  // Nothing is debited any more, so there is no later month to wait for.
  if (failedRenewal(plan)) return through;
  const deadline = addDays(through, -settings.changeCutoffDays);
  const bookedAfter = plan.charges.some(
    (charge) => charge.kind === "initial" && charge.coversFrom > deadline,
  );
  const inTime =
    today <= deadline ||
    (bookedAfter && today < addDays(through, -settings.debitLeadDays));
  return inTime ? through : nextBillingDay(through, settings.billingDay);
}

/** True while a planned end or downgrade can still be taken back. */
export function canKeepPlan(
  plan: Pick<
    PlanState,
    "status" | "term" | "endsOn" | "endReason" | "changeOn"
  >,
  settings: Pick<ClaudeSettings, "changeCutoffDays">,
  today: Day,
) {
  if (plan.status === "ended" || plan.term === "once") return false;
  const day = plan.endsOn ?? plan.changeOn;
  if (!day || (plan.endsOn && plan.endReason !== "cancelled")) return false;
  return today <= addDays(day, -settings.changeCutoffDays);
}

/** What a second try for a failed renewal costs, or null if there is none. */
export function quoteRetry(
  plan: PlanState,
  settings: ClaudeSettings,
  prices: readonly TierPrices[],
  today: Day,
) {
  const renewal = nextRenewal(plan, settings.billingDay);
  if (!renewal || !failedRenewal(plan) || renewal.covers.start <= today)
    return null;
  const price = renewalPrice(renewal, settings.billingDay, prices);
  if (price === null) return null;
  const feeCents = settings.failedDebitFeeCents;
  return { ...renewal, feeCents, amountCents: price + feeCents };
}

export type PlanChanges = Pick<
  PlanState,
  "status" | "tier" | "endsOn" | "endReason" | "nextTier" | "changeOn"
> & {
  providedChargeIds: string[];
  newTasks: { chargeId: string | null; kind: SeatTaskKind; dueOn: Day }[];
  cancelTaskIds: string[];
  refunds: { chargeId: string; reason: RefundReason }[];
  /** Each is sent at most once, so repeating one is harmless. */
  chargeEmails: {
    chargeId: string;
    kind: "payment_failed" | "payment_returned" | "task_open" | "refund_due";
    sendOn: Day;
  }[];
  planEmail: "paused" | "plan_ended" | null;
};

/**
 * What follows from the payments of a plan on `today`. Runs after every payment
 * report and once a day, and changes nothing when run again.
 *
 * START pays for a seat only after the member's payment is confirmed. So a plan
 * whose next month is not confirmed on the billing day stops, and starts again
 * if the money still arrives.
 */
export function settlePlan(plan: PlanState, today: Day): PlanChanges {
  const next: PlanChanges = {
    status: plan.status,
    tier: plan.tier,
    endsOn: plan.endsOn,
    endReason: plan.endReason,
    nextTier: plan.nextTier,
    changeOn: plan.changeOn,
    providedChargeIds: [],
    newTasks: [],
    cancelTaskIds: [],
    refunds: [],
    chargeEmails: [],
    planEmail: null,
  };
  // Worked on as a copy, because later steps build on earlier ones.
  const charges = plan.charges.map((charge) => ({ ...charge }));
  const open = plan.tasks.filter((task) => task.status === "open");
  const cancel = (matches: (task: (typeof open)[number]) => boolean) => {
    for (const task of open)
      if (matches(task) && !next.cancelTaskIds.includes(task.id))
        next.cancelTaskIds.push(task.id);
  };
  const isOpen = (matches: (task: (typeof open)[number]) => boolean) =>
    open.some((task) => matches(task) && !next.cancelTaskIds.includes(task.id));
  const addTask = (charge: PlanCharge, kind: "new_seat" | "upgrade") => {
    if (
      plan.tasks.some(
        (task) => task.chargeId === charge.id && task.status !== "cancelled",
      )
    )
      return;
    const dueOn = charge.coversFrom > today ? charge.coversFrom : today;
    next.newTasks.push({ chargeId: charge.id, kind, dueOn });
    next.chargeEmails.push({
      chargeId: charge.id,
      kind: "task_open",
      sendOn: dueOn,
    });
  };
  const addPlanTask = (kind: "downgrade" | "remove") => {
    if (!isOpen((task) => task.kind === kind))
      next.newTasks.push({ chargeId: null, kind, dueOn: today });
  };

  for (const charge of charges) {
    if (!isLost(charge.status)) continue;
    next.chargeEmails.push({
      chargeId: charge.id,
      kind: "payment_failed",
      sendOn: today,
    });
    cancel((task) => task.chargeId === charge.id);
    if (!charge.provided) continue;
    // The seat is already paid, so a person talks to the member. The plan does
    // not renew unless the next month is already being debited.
    next.chargeEmails.push({
      chargeId: charge.id,
      kind: "payment_returned",
      sendOn: today,
    });
    if (plan.status !== "active" || !covers(charge, today)) continue;
    const renewed = charges.some(
      (other) =>
        other !== charge &&
        isBase(other) &&
        isLive(other) &&
        other.coversFrom >= charge.coversUntil,
    );
    if (renewed) continue;
    if (isBase(charge)) {
      next.endsOn = charge.coversUntil;
      next.endReason = "payment_returned";
    } else {
      next.nextTier = "standard";
      next.changeOn = charge.coversUntil;
    }
  }

  const hasLiveUpgrade = charges.some(
    (charge) =>
      charge.kind === "upgrade" && isLive(charge) && charge.coversUntil > today,
  );
  // Premium for one month that never came about.
  if (
    next.nextTier === "standard" &&
    next.tier === "standard" &&
    !hasLiveUpgrade
  )
    next.nextTier = next.changeOn = null;

  const bases = charges.filter(isBase);
  const waiting = bases.some((charge) => isInFlight(charge.status));
  const upcoming = bases
    .filter(
      (charge) =>
        isPaid(charge.status) && !charge.provided && charge.coversUntil > today,
    )
    .sort((a, b) => (a.coversFrom < b.coversFrom ? -1 : 1))[0];
  const end = (fallback: EndReason) => {
    next.status = "ended";
    next.endReason ??= fallback;
  };

  if (plan.status === "active") {
    const paid = paidTierOn(charges, today);
    if (paid) {
      for (const charge of charges)
        if (
          charge.kind !== "upgrade" &&
          isPaid(charge.status) &&
          !charge.provided &&
          covers(charge, today)
        ) {
          charge.provided = true;
          next.providedChargeIds.push(charge.id);
        }
      if (paid === "standard" && next.tier === "premium") {
        next.tier = "standard";
        if (plan.seat === "premium") addPlanTask("downgrade");
      }
      if (next.changeOn && next.changeOn <= today)
        next.nextTier = next.changeOn = null;
    } else if (waiting || upcoming) {
      next.status = "pending";
      next.planEmail = "paused";
    } else {
      end(
        plan.term === "once"
          ? "one_month"
          : failedRenewal(plan)
            ? "payment_failed"
            : "not_debited",
      );
      next.planEmail = "plan_ended";
    }
  }
  if (next.status === "pending" || next.status === "setup") {
    if (upcoming) {
      next.status = "setup";
      addTask(upcoming, "new_seat");
      cancel((task) => task.kind === "remove");
    } else if (waiting) next.status = "pending";
    else {
      const neverSetUp = bases.some((charge) => isPaid(charge.status));
      end(neverSetUp ? "never_set_up" : "payment_failed");
      if (neverSetUp || bases.some((charge) => charge.provided))
        next.planEmail = "plan_ended";
    }
  }

  if (next.status !== "ended") {
    for (const charge of charges) {
      if (
        next.status !== "active" ||
        charge.kind !== "upgrade" ||
        !isPaid(charge.status) ||
        charge.provided ||
        charge.coversUntil <= today
      )
        continue;
      const basePaid =
        !charge.isDifference ||
        bases.some(
          (base) => base.coversUntil === charge.coversUntil && counts(base),
        );
      if (basePaid && upcoming !== charge) addTask(charge, "upgrade");
    }
    // The upgrade failed, but the month after it was already paid as Premium.
    const premium = charges.find(
      (charge) =>
        charge.kind === "renewal" &&
        charge.tier === "premium" &&
        isPaid(charge.status) &&
        covers(charge, today),
    );
    if (next.status === "active" && premium && plan.seat === "standard")
      addTask(premium, "upgrade");
  }

  for (const charge of charges) {
    if (!isPaid(charge.status) || charge.provided) continue;
    const baseLost =
      charge.isDifference &&
      charge.coversFrom <= today &&
      !bases.some(
        (base) => base.coversUntil === charge.coversUntil && isLive(base),
      );
    if (next.status !== "ended" && charge.coversUntil > today && !baseLost)
      continue;
    cancel((task) => task.chargeId === charge.id);
    if (charge.hasRefund) continue;
    next.refunds.push({
      chargeId: charge.id,
      reason: baseLost ? "plan_below_not_paid" : "no_access",
    });
    next.chargeEmails.push({
      chargeId: charge.id,
      kind: "refund_due",
      sendOn: today,
    });
  }

  if (next.status === "ended") {
    cancel((task) => task.kind !== "remove");
    next.newTasks = [];
    next.chargeEmails = next.chargeEmails.filter(
      (email) => email.kind !== "task_open",
    );
  }
  if (plan.seat && (next.status === "ended" || next.status === "pending"))
    addPlanTask("remove");
  return next;
}

export type SeatAtRenewal = {
  /** Null means START must not pay for this seat again. */
  tier: ClaudeTier | null;
  reason: EndReason | "downgraded" | "not_confirmed" | null;
};

/**
 * The seat START should have for this plan when Claude renews on `billingDay`.
 * More expensive seats are bought after that day, so they do not count here.
 */
export function seatAtRenewal(plan: PlanState, renewsOn: Day): SeatAtRenewal {
  if (!plan.seat) return { tier: null, reason: null };
  if (plan.status === "ended") return { tier: null, reason: plan.endReason };
  const paid = paidTierOn(plan.charges, renewsOn);
  if (paid === "standard" && plan.seat === "premium")
    return { tier: "standard", reason: "downgraded" };
  if (paid) return { tier: plan.seat, reason: null };
  if (plan.endsOn && plan.endsOn <= renewsOn)
    return { tier: null, reason: plan.endReason ?? "cancelled" };
  const waiting = plan.charges.some(
    (charge) =>
      isBase(charge) && isInFlight(charge.status) && covers(charge, renewsOn),
  );
  return {
    tier: null,
    reason: waiting
      ? "not_confirmed"
      : plan.term === "once"
        ? "one_month"
        : failedRenewal(plan)
          ? "payment_failed"
          : "not_debited",
  };
}
