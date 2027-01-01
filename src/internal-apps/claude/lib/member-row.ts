import { addDays, type Day, formatDay } from "./billing";
import { isLost } from "./charges";
import { failedRenewal, nextRenewal, paidThrough } from "./plan-state";
import {
  accessLabel,
  type PlanForView,
  paymentLabel,
  type Tone,
} from "./plan-view";
import { TIER_INFO } from "./plans";
import { SEAT_TASK_TEXT } from "./seat-tasks";

/** One line in the list of all members with Claude. */
export function memberRow(plan: PlanForView, billingDay: number, today: Day) {
  const todo = plan.tasks.find(
    (task) => task.status === "open" && task.dueOn <= today,
  );
  const upgrade = plan.charges.find(
    (charge) =>
      charge.kind === "upgrade" &&
      charge.coversUntil > today &&
      !charge.provided &&
      !isLost(charge.status),
  );
  const failed = failedRenewal(plan);
  const returned = plan.charges.some(
    (charge) =>
      isLost(charge.status) && charge.provided && charge.coversUntil > today,
  );
  const access: { text: string; tone: Tone } = todo
    ? { text: `To do: ${SEAT_TASK_TEXT[todo.kind].name}`, tone: "bad" }
    : accessLabel(plan);
  return {
    plan: TIER_INFO[plan.tier].name,
    payment: paymentLabel(plan, upgrade, today),
    access,
    renewal: renewalText(plan, billingDay, failed !== undefined),
    needsAction: Boolean(todo) || returned,
  };
}

function renewalText(plan: PlanForView, billingDay: number, failed: boolean) {
  const through = paidThrough(plan.charges);
  if (plan.status === "ended") return "Ended";
  if (plan.endsOn) return `Ends ${formatDay(addDays(plan.endsOn, -1))}`;
  if (!through) return "None";
  if (plan.term === "once" || failed)
    return `Ends ${formatDay(addDays(through, -1))}`;
  const renewal = nextRenewal(plan, billingDay);
  return renewal
    ? `${formatDay(through)}${renewal.tier === plan.tier ? "" : `, as ${TIER_INFO[renewal.tier].name}`}`
    : "None";
}
