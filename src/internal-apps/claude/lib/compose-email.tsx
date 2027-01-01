import type { ReactElement } from "react";
import { ClaudeEmail } from "@/emails/claude/claude-email";
import type { DueEmail } from "../db/store";
import { formatDay, formatPeriod, lastDayOf } from "./billing";
import { isLost } from "./charges";
import { formatEuro } from "./money";
import { TIER_INFO } from "./plans";

export type ClaudeMessage = {
  subject: string;
  toAdmins: boolean;
  react: ReactElement;
};

type Content = Pick<
  DueEmail,
  | "kind"
  | "chargeKind"
  | "chargeStatus"
  | "tier"
  | "term"
  | "amountCents"
  | "coversFrom"
  | "coversUntil"
  | "taskStatus"
  | "memberName"
  | "firstName"
  | "email"
>;

/** Null if the email is no longer true, for example for a cancelled task. */
export function composeEmail(
  email: Content,
  cockpitUrl: string,
): ClaudeMessage | null {
  const plan = `Claude ${TIER_INFO[email.tier].name}`;
  const upgrade = email.chargeKind === "upgrade";
  const covers = { start: email.coversFrom, end: email.coversUntil };
  const payment = [
    { label: "Plan", value: plan },
    { label: "Amount", value: formatEuro(email.amountCents) },
    { label: "For", value: formatPeriod(covers) },
  ];
  const planLink = { label: "See my plan", href: `${cockpitUrl}/claude` };
  const seatsLink = {
    label: "Open Claude seats",
    href: `${cockpitUrl}/claude/seats`,
  };
  const member = (
    subject: string,
    paragraphs: string[],
    rows?: typeof payment,
  ) => ({
    subject,
    toAdmins: false,
    react: (
      <ClaudeEmail
        title={subject}
        greeting={`Hi ${email.firstName},`}
        paragraphs={paragraphs}
        rows={rows}
        cta={planLink}
      />
    ),
  });
  const admins = (
    subject: string,
    paragraphs: string[],
    rows?: typeof payment,
  ) => ({
    subject,
    toAdmins: true,
    react: (
      <ClaudeEmail
        title={subject}
        greeting="Hi,"
        paragraphs={paragraphs}
        rows={rows}
        cta={seatsLink}
      />
    ),
  });

  switch (email.kind) {
    case "booked":
      if (isLost(email.chargeStatus)) return null;
      return member(
        upgrade ? "Your Claude upgrade is booked" : `You booked ${plan}`,
        [
          "We debit the amount below through the direct debit you already use for your membership.",
          "Your bank usually needs about a week to confirm it. Then we set up your access and email you.",
          ...(upgrade
            ? []
            : [
                email.term === "once"
                  ? `Your plan ends on ${formatDay(lastDayOf(covers))} by itself.`
                  : "Your plan renews each month until you cancel.",
              ]),
        ],
        payment,
      );
    case "payment_failed":
      return member(
        "Your Claude payment did not go through",
        [
          email.taskStatus === "done"
            ? "Your bank returned the payment below. We will contact you about your plan."
            : upgrade
              ? "Your bank did not pay the amount below, so the upgrade does not happen. Your current plan stays as it is."
              : "Your bank did not pay the amount below, so your plan does not start. You can book again at any time.",
        ],
        payment,
      );
    case "access_ready":
      return member(
        upgrade
          ? "Your Claude upgrade is active"
          : "Your Claude access is ready",
        [
          upgrade
            ? `You can use ${plan} now. Sign in to Claude as before.`
            : `You can use ${plan} now. Accept the invitation from Claude in your inbox, then sign in at claude.ai with ${email.email ?? "your START Berlin address"}.`,
        ],
      );
    case "task_open":
      if (email.taskStatus !== "open") return null;
      return admins(
        upgrade
          ? `Claude: move ${email.memberName} to Premium`
          : `Claude: set up ${email.memberName}`,
        [
          upgrade
            ? "The payment is confirmed. Replace the member’s Standard seat with a Premium seat in Claude, then mark it as done in Cockpit."
            : `The payment is confirmed. Buy a ${TIER_INFO[email.tier].name} seat in Claude and invite the member, then mark it as done in Cockpit.`,
        ],
        [
          { label: "Member", value: email.memberName },
          { label: "Email", value: email.email ?? "none" },
          ...payment,
        ],
      );
    case "payment_returned":
      return admins(
        `Claude: payment from ${email.memberName} was returned`,
        [
          "The bank returned a payment after the seat was set up. Contact the member and decide whether the seat stays.",
        ],
        [{ label: "Member", value: email.memberName }, ...payment],
      );
  }
}
