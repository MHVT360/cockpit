import {
  addDays,
  berlinToday,
  CONFIRMATION_DAYS,
  type Day,
  formatDay,
  formatPeriod,
  lastDayOf,
} from "./billing";
import {
  type ChargeKind,
  type ChargeStatus,
  isInFlight,
  isLost,
  isPaid,
  type PlanStatus,
} from "./charges";
import { formatEuro } from "./money";
import type { ClaudeTerm } from "./plans";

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

type PlanForView = {
  status: PlanStatus;
  term: ClaudeTerm;
  charges: {
    kind: ChargeKind;
    status: ChargeStatus;
    amountCents: number;
    coversFrom: Day;
    coversUntil: Day;
    taskStatus: string | null;
    createdAt: Date;
  }[];
};

/** What the member reads at the top of their plan. Payments come newest first. */
export function describePlan(plan: PlanForView, today: Day = berlinToday()) {
  const upgrade = plan.charges.find((charge) => charge.kind === "upgrade");
  const initial = plan.charges.find((charge) => charge.kind === "initial");
  const upgradeOpen =
    upgrade && !isLost(upgrade.status) && upgrade.taskStatus !== "done"
      ? upgrade
      : undefined;
  // A failed upgrade changes nothing about the plan that is already paid.
  const current =
    upgradeOpen ??
    plan.charges.find(
      (charge) =>
        !(
          charge.kind === "upgrade" &&
          isLost(charge.status) &&
          charge.taskStatus !== "done"
        ),
    );
  const payment: Label =
    upgradeOpen && isInFlight(upgradeOpen.status)
      ? { text: "Upgrade being debited", tone: "wait" }
      : current
        ? CHARGE_LABEL[current.status]
        : CHARGE_LABEL.created;
  const access: Label =
    plan.status === "active"
      ? { text: "Active", tone: "good" }
      : plan.status === "setup"
        ? { text: "Being set up", tone: "wait" }
        : { text: "Waiting for payment", tone: "wait" };
  return {
    payment,
    access,
    period: periodOf(plan, today),
    notice: notice(plan, initial, upgrade, upgradeOpen),
  };
}

function periodOf(plan: PlanForView, today: Day) {
  const paid = plan.charges.filter((charge) => isPaid(charge.status));
  if (plan.status === "active" && paid.length > 0) {
    const until = paid.reduce(
      (latest, charge) =>
        charge.coversUntil > latest ? charge.coversUntil : latest,
      "",
    );
    return {
      label: "Paid until",
      text: formatDay(lastDayOf({ start: today, end: until })),
    };
  }
  const first = plan.charges.at(-1);
  return {
    label: "Covers",
    text: first
      ? formatPeriod({ start: first.coversFrom, end: first.coversUntil })
      : "",
  };
}

function notice(
  plan: PlanForView,
  initial: PlanForView["charges"][number] | undefined,
  upgrade: PlanForView["charges"][number] | undefined,
  upgradeOpen: PlanForView["charges"][number] | undefined,
): { title: string; text: string } | null {
  const likelyStart = (charge: PlanForView["charges"][number]) => {
    const confirmed = addDays(berlinToday(charge.createdAt), CONFIRMATION_DAYS);
    return confirmed > charge.coversFrom ? confirmed : charge.coversFrom;
  };
  const onceText =
    plan.term === "once" && initial
      ? ` Your plan ends on ${formatDay(lastDayOf({ start: initial.coversFrom, end: initial.coversUntil }))} by itself.`
      : "";
  if (plan.status === "pending" && initial)
    return {
      title: `Thanks, we are debiting ${formatEuro(initial.amountCents)}`,
      text: `Your bank needs about a week to confirm it, so your access will probably start around ${formatDay(likelyStart(initial))}. We email you.${onceText}`,
    };
  if (plan.status === "setup" && initial)
    return {
      title: "Your payment is confirmed",
      text: `We set up your access${initial.coversFrom > berlinToday() ? ` on ${formatDay(initial.coversFrom)}` : " now"}. You get an email when you can start.${onceText}`,
    };
  if (upgradeOpen)
    return isInFlight(upgradeOpen.status)
      ? {
          title: "Your upgrade is on its way",
          text: `We are debiting ${formatEuro(upgradeOpen.amountCents)}. You keep Standard until Premium is ready, probably around ${formatDay(likelyStart(upgradeOpen))}. We email you.`,
        }
      : {
          title: "Your upgrade is paid",
          text: `We set up Premium${upgradeOpen.coversFrom > berlinToday() ? ` on ${formatDay(upgradeOpen.coversFrom)}` : " now"}. You keep Standard until then. We email you.`,
        };
  if (upgrade && isLost(upgrade.status) && upgrade.taskStatus !== "done")
    return {
      title: "Your upgrade did not go through",
      text: "Your bank did not pay it, so you keep Standard. You can try again.",
    };
  if (
    plan.charges.some(
      (charge) => isLost(charge.status) && charge.taskStatus === "done",
    )
  )
    return {
      title: "Your bank returned a payment",
      text: "We will contact you about your plan.",
    };
  return null;
}
