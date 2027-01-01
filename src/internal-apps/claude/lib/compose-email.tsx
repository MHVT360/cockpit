import type { ReactElement } from "react";
import { ClaudeEmail } from "@/emails/claude/claude-email";
import type { DueEmail } from "../db/store";
import { addDays, formatDay, formatPeriod, lastDayOf } from "./billing";
import { type EndReason, isLost } from "./charges";
import { formatEuro } from "./money";
import { TIER_INFO } from "./plans";

export type ClaudeMessage = {
  subject: string;
  toAdmins: boolean;
  react: ReactElement;
};

type Content = Omit<DueEmail, "id">;

const ENDED_BECAUSE: Record<EndReason, string> = {
  payment_failed: "Your bank did not pay the last debit.",
  payment_returned: "Your bank returned a payment.",
  cancelled: "You cancelled it.",
  one_month: "You booked it for one period only.",
  not_debited: "We could not debit the next month.",
  left_start: "It is only for members and Supporting Alumni of START Berlin.",
  ended_by_admin: "An admin at START Berlin ended it.",
  never_set_up:
    "We could not set up your access in time. We are sorry. You get your money back.",
};

/** Null if the email is no longer true, for example for a cancelled task. */
export function composeEmail(
  email: Content,
  cockpitUrl: string,
): ClaudeMessage | null {
  const { charge, plan, member, data, taskStatus } = email;
  const compose = (
    toAdmins: boolean,
    subject: string,
    paragraphs: string[],
    rows?: { label: string; value: string }[],
  ) => ({
    subject,
    toAdmins,
    react: (
      <ClaudeEmail
        title={subject}
        greeting={toAdmins || !member ? "Hi," : `Hi ${member.firstName},`}
        paragraphs={paragraphs}
        rows={rows}
        cta={
          toAdmins
            ? { label: "Open Claude seats", href: `${cockpitUrl}/claude/seats` }
            : { label: "See my plan", href: `${cockpitUrl}/claude` }
        }
      />
    ),
  });

  if (email.kind === "review_due") {
    const renewsOn = data.appliesFrom ? formatDay(data.appliesFrom) : "soon";
    return compose(true, `Claude: check the seats before ${renewsOn}`, [
      `Claude renews START’s seats on ${renewsOn}. Cockpit shows how many seats are paid for the next month.`,
      "Set this number in Claude and mark it as done, so START pays for no seat that nobody paid for.",
    ]);
  }
  if (email.kind === "seat_changes")
    return compose(true, "Claude: seats to remove or downgrade", [
      "Some plans ended or changed to Standard. Make these changes in Claude, then mark them as done in Cockpit.",
    ]);
  if (!plan || !member) return null;

  const tierName = (tier = charge?.tier ?? data.tier) =>
    `Claude ${TIER_INFO[tier ?? "standard"].name}`;

  switch (email.kind) {
    case "renewal_notice": {
      if (
        plan.status === "ended" ||
        !data.coversFrom ||
        !data.coversUntil ||
        !data.debitOn ||
        !data.changeBy ||
        data.amountCents === undefined
      )
        return null;
      return compose(
        false,
        `Your next Claude debit is on ${formatDay(data.debitOn)}`,
        [
          "We debit the amount below through your direct debit. You don’t have to do anything.",
          `Do you want to cancel or change your plan? Do it in Cockpit by ${formatDay(data.changeBy)}.`,
        ],
        [
          { label: "Plan", value: tierName(data.tier) },
          { label: "Amount", value: formatEuro(data.amountCents) },
          {
            label: "For",
            value: formatPeriod({
              start: data.coversFrom,
              end: data.coversUntil,
            }),
          },
        ],
      );
    }
    case "mandate_missing":
      if (plan.status === "ended" || !data.coversFrom) return null;
      return compose(false, "Claude: please set up your direct debit again", [
        "Your direct debit is no longer valid, so we cannot debit the next month.",
        `Set it up again under Membership in Cockpit as soon as you can. Otherwise your plan ends on ${formatDay(addDays(data.coversFrom, -1))}.`,
      ]);
    case "cancelled":
      if (!data.appliesFrom) return null;
      return compose(false, `You cancelled ${tierName(data.tier)}`, [
        `You can use Claude until ${formatDay(addDays(data.appliesFrom, -1))}. Nothing is debited for the time after that.`,
      ]);
    case "downgraded":
      if (!data.appliesFrom) return null;
      return compose(
        false,
        `You move to Claude Standard on ${formatDay(data.appliesFrom)}`,
        [
          `You keep Premium until ${formatDay(addDays(data.appliesFrom, -1))}. From then on you pay the price for Standard.`,
        ],
      );
    case "paused":
      if (plan.status !== "pending") return null;
      return compose(false, "Your Claude access is paused", [
        "Your bank has not confirmed the payment for this month yet.",
        "You don’t have to do anything. We set up your access again once the payment arrives, and email you.",
      ]);
    case "plan_ended":
      return compose(false, `${tierName(data.tier)} has ended`, [
        ENDED_BECAUSE[data.endReason ?? "cancelled"],
        ...(data.endReason === "left_start"
          ? []
          : ["You can book Claude again in Cockpit at any time."]),
      ]);
  }

  if (!charge) return null;
  const name = tierName();
  const upgrade = charge.kind === "upgrade";
  const renewal = charge.kind === "renewal";
  const covers = { start: charge.coversFrom, end: charge.coversUntil };
  const payment = [
    { label: "Plan", value: name },
    { label: "Amount", value: formatEuro(charge.amountCents) },
    { label: "For", value: formatPeriod(covers) },
  ];
  const withMember = [{ label: "Member", value: member.name }, ...payment];

  switch (email.kind) {
    case "booked":
      if (isLost(charge.status)) return null;
      return compose(
        false,
        upgrade ? "Your Claude upgrade is booked" : `You booked ${name}`,
        [
          "We debit the amount below through the direct debit you already use for your membership.",
          "Your bank usually needs about a week to confirm it. Then we set up your access and email you.",
          ...(upgrade
            ? []
            : [
                plan.term === "once"
                  ? `Your plan ends on ${formatDay(lastDayOf(covers))} by itself.`
                  : "Your plan renews each month until you cancel.",
              ]),
        ],
        payment,
      );
    case "payment_failed":
      return compose(
        false,
        "Your Claude payment did not go through",
        [
          charge.provided
            ? "Your bank returned the payment below. We will contact you about your plan."
            : upgrade
              ? "Your bank did not pay the amount below, so the upgrade does not happen. Your current plan stays as it is."
              : renewal
                ? plan.status === "ended"
                  ? "Your bank did not pay the amount below, so your plan has ended. You can book again at any time."
                  : `Your bank did not pay the amount below. Your plan ends on ${formatDay(addDays(charge.coversFrom, -1))}, unless you try again in Cockpit before then.`
                : "Your bank did not pay the amount below, so your plan does not start. You can book again at any time.",
        ],
        payment,
      );
    case "access_ready":
      return compose(
        false,
        upgrade
          ? "Your Claude upgrade is active"
          : "Your Claude access is ready",
        [
          upgrade || renewal
            ? `You can use ${name} now. Sign in to Claude as before.`
            : `You can use ${name} now. Accept the invitation from Claude in your inbox, then sign in at claude.ai with ${member.email ?? "your START Berlin address"}.`,
        ],
      );
    case "refunded":
      return compose(
        false,
        "You get money back for Claude",
        [
          "We pay back the amount below to your bank account. This can take a few days.",
        ],
        payment,
      );
    case "task_open":
      if (taskStatus !== "open") return null;
      return compose(
        true,
        upgrade
          ? `Claude: move ${member.name} to Premium`
          : `Claude: set up ${member.name}`,
        [
          upgrade
            ? "The payment is confirmed. Replace the member’s Standard seat with a Premium seat in Claude, then mark it as done in Cockpit."
            : `The payment is confirmed. Buy a ${TIER_INFO[charge.tier].name} seat in Claude and invite the member, then mark it as done in Cockpit.`,
        ],
        [
          { label: "Member", value: member.name },
          { label: "Email", value: member.email ?? "none" },
          ...payment,
        ],
      );
    case "payment_returned":
      return compose(
        true,
        `Claude: payment from ${member.name} was returned`,
        [
          "The bank returned a payment for a seat that is already in use. Contact the member about the missing money. Cockpit shows when the plan ends.",
        ],
        withMember,
      );
    case "refund_due":
      return compose(
        true,
        `Claude: pay ${formatEuro(charge.amountCents)} back to ${member.name}`,
        [
          "The member paid for Claude but could not use what they paid for. Check it in Cockpit and pay the money back.",
        ],
        withMember,
      );
  }
}
