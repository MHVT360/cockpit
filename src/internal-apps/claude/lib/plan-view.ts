import {
  addDays,
  berlinToday,
  CONFIRMATION_DAYS,
  type Day,
  formatDay,
  formatPeriod,
  type TierPrices,
} from "./billing";
import { type ChargeStatus, isInFlight, isLost, isPaid } from "./charges";
import { formatEuro } from "./money";
import {
  canKeepPlan,
  failedRenewal,
  nextRenewal,
  type PlanCharge,
  type PlanState,
  paidThrough,
  renewalPrice,
} from "./plan-state";
import type { ClaudeSettings } from "./settings";

export type Tone = "good" | "wait" | "bad";
type Label = { text: string; tone: Tone };

export const CHARGE_LABEL: Record<ChargeStatus, Label> = {
  created: { text: "Being debited", tone: "wait" },
  submitted: { text: "Being debited", tone: "wait" },
  confirmed: { text: "Paid", tone: "good" },
  paid_out: { text: "Paid", tone: "good" },
  failed: { text: "Not paid", tone: "bad" },
  cancelled: { text: "Cancelled", tone: "bad" },
  charged_back: { text: "Returned", tone: "bad" },
};

export type PlanForView = Omit<PlanState, "charges" | "tasks"> & {
  activatedAt: Date | null;
  tasks: (PlanState["tasks"][number] & { dueOn: Day })[];
  charges: (PlanCharge & { amountCents: number; createdAt: Date })[];
};
type ChargeForView = PlanForView["charges"][number];

export type Notice = {
  title: string;
  text: string;
  tone: Tone;
  /** What the member can do about it right here. */
  action?: "keep" | "retry" | "mandate";
};

type Context = {
  today: Day;
  settings: ClaudeSettings;
  prices: readonly TierPrices[];
  hasMandate: boolean;
};

const lastDayBefore = (day: Day) => formatDay(addDays(day, -1));

/** What the member reads at the top of their plan. Payments come newest first. */
export function describePlan(plan: PlanForView, context: Context) {
  const { today } = context;
  const upgrade = plan.charges.find(
    (charge) => charge.kind === "upgrade" && charge.coversUntil > today,
  );
  const upgradeOpen =
    upgrade && !isLost(upgrade.status) && !upgrade.provided
      ? upgrade
      : undefined;
  return {
    payment: paymentLabel(plan, upgradeOpen, today),
    access: accessLabel(plan),
    period: periodOf(plan, today),
    nextDebit: nextDebit(plan, context),
    notice: notice(plan, upgrade, upgradeOpen, context),
  };
}

export function accessLabel(
  plan: Pick<PlanForView, "status" | "activatedAt">,
): Label {
  if (plan.status === "active") return { text: "Active", tone: "good" };
  if (plan.status === "setup") return { text: "Being set up", tone: "wait" };
  if (plan.status === "ended") return { text: "Ended", tone: "bad" };
  return plan.activatedAt
    ? { text: "Paused", tone: "bad" }
    : { text: "Waiting for payment", tone: "wait" };
}

export function paymentLabel(
  plan: PlanForView,
  upgradeOpen: ChargeForView | undefined,
  today: Day,
): Label {
  if (upgradeOpen && isInFlight(upgradeOpen.status))
    return { text: "Upgrade being debited", tone: "wait" };
  // A failed upgrade changes nothing about the plan that is already paid.
  const current = plan.charges.find(
    (charge) =>
      charge.kind !== "upgrade" || !isLost(charge.status) || charge.provided,
  );
  if (!current) return CHARGE_LABEL.created;
  const label = CHARGE_LABEL[current.status];
  return current.kind === "renewal" && current.coversFrom > today
    ? {
        ...label,
        text: `${label.text} (from ${formatDay(current.coversFrom)})`,
      }
    : label;
}

function periodOf(plan: PlanForView, today: Day) {
  const until = plan.charges
    .filter((charge) => isPaid(charge.status) && !charge.isDifference)
    .reduce(
      (latest, charge) =>
        charge.coversUntil > latest ? charge.coversUntil : latest,
      "",
    );
  if (plan.status === "active" && until > today)
    return { label: "Paid until", text: lastDayBefore(until) };
  const first =
    plan.charges.find(
      (charge) => !isLost(charge.status) && charge.coversUntil > today,
    ) ?? plan.charges[0];
  return {
    label: "Covers",
    text: first
      ? formatPeriod({ start: first.coversFrom, end: first.coversUntil })
      : "",
  };
}

export function nextDebit(plan: PlanForView, context: Context) {
  const renewal = nextRenewal(plan, context.settings.billingDay);
  const amount =
    renewal &&
    renewalPrice(renewal, context.settings.billingDay, context.prices);
  if (!renewal || !amount || failedRenewal(plan)) return "None";
  const day = addDays(renewal.covers.start, -context.settings.debitLeadDays);
  return day > context.today
    ? `${formatEuro(amount)} on ${formatDay(day)}`
    : `${formatEuro(amount)}, very soon`;
}

function notice(
  plan: PlanForView,
  upgrade: ChargeForView | undefined,
  upgradeOpen: ChargeForView | undefined,
  context: Context,
): Notice | null {
  const { today, settings } = context;
  const initial = plan.charges.find((charge) => charge.kind === "initial");
  const likelyStart = (charge: ChargeForView) => {
    const confirmed = addDays(berlinToday(charge.createdAt), CONFIRMATION_DAYS);
    return confirmed > charge.coversFrom ? confirmed : charge.coversFrom;
  };
  const from = (charge: ChargeForView) =>
    charge.coversFrom > today ? ` on ${formatDay(charge.coversFrom)}` : " now";
  const endText = plan.endsOn
    ? ` Your plan ends on ${lastDayBefore(plan.endsOn)}.`
    : plan.term === "once" && initial
      ? ` Your plan ends on ${lastDayBefore(initial.coversUntil)} by itself.`
      : "";
  const canKeep = canKeepPlan(plan, settings, today);

  if (plan.status === "pending" && plan.activatedAt)
    return {
      title: "Your access is paused",
      text: "Your bank has not confirmed the payment for this month yet. Once it does, we set up your access again and email you.",
      tone: "bad",
    };
  if (plan.status === "pending" && initial)
    return {
      title: `Thanks, we are debiting ${formatEuro(initial.amountCents)}`,
      text: `Your bank needs about a week to confirm it, so your access will probably start around ${formatDay(likelyStart(initial))}. We email you.${endText}`,
      tone: "wait",
      action: canKeep ? "keep" : undefined,
    };
  if (plan.status === "setup") {
    const next = plan.charges.findLast(
      (charge) =>
        isPaid(charge.status) && !charge.provided && charge.coversUntil > today,
    );
    return {
      title: "Your payment is confirmed",
      text: `We set up your access${next ? from(next) : " now"}. You get an email when you can start.${endText}`,
      tone: "wait",
      action: canKeep ? "keep" : undefined,
    };
  }

  const failed = failedRenewal(plan);
  if (failed && nextRenewal(plan, settings.billingDay))
    return {
      title: "Your bank did not pay the next month",
      text: `Your plan ends on ${lastDayBefore(failed.coversFrom)}. Want to keep it? Check that your account has enough money and try again.`,
      tone: "bad",
      action: "retry",
    };
  if (
    plan.charges.some(
      (charge) =>
        isLost(charge.status) && charge.provided && charge.coversUntil > today,
    )
  )
    return {
      title: "Your bank returned a payment",
      text: `We will contact you about it.${endText}`,
      tone: "bad",
    };
  if (plan.endsOn)
    return {
      title: `Your plan ends on ${lastDayBefore(plan.endsOn)}`,
      text: `You can use Claude until then. Nothing more will be debited${paidThrough(plan.charges) === plan.endsOn ? "" : " after that"}.`,
      tone: "wait",
      action: canKeep ? "keep" : undefined,
    };
  if (!context.hasMandate && nextRenewal(plan, settings.billingDay))
    return {
      title: "Your direct debit is no longer valid",
      text: "Set it up again, or your plan ends after the month you already paid for.",
      tone: "bad",
      action: "mandate",
    };
  if (upgradeOpen)
    return isInFlight(upgradeOpen.status)
      ? {
          title: "Your upgrade is on its way",
          text: `We are debiting ${formatEuro(upgradeOpen.amountCents)}. You keep Standard until Premium is ready, probably around ${formatDay(likelyStart(upgradeOpen))}. We email you.`,
          tone: "wait",
        }
      : {
          title: "Your upgrade is paid",
          text: `We set up Premium${from(upgradeOpen)}. You keep Standard until then. We email you.`,
          tone: "wait",
        };
  if (upgrade && isLost(upgrade.status) && !upgrade.provided)
    return {
      title: "Your upgrade did not go through",
      text: "Your bank did not pay it, so you keep Standard. You can try again.",
      tone: "bad",
    };
  if (plan.nextTier && plan.changeOn)
    return {
      title: `You move to Standard on ${formatDay(plan.changeOn)}`,
      text: `You keep Premium until ${lastDayBefore(plan.changeOn)}.`,
      tone: "wait",
      action: canKeep ? "keep" : undefined,
    };
  return null;
}
