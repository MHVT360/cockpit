import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createMetadata } from "@/lib/metadata";
import { can } from "@/lib/permissions/server";
import { PageTitle } from "../components/page-title";
import { PaymentsTable } from "../components/payments-table";
import { EndPlanButton, RefundButton } from "../components/seat-buttons";
import { getPlan, getSettings } from "../db/queries";
import { isPaid } from "../lib/charges";
import { currentDay } from "../lib/clock";
import { memberRow } from "../lib/member-row";
import { formatEuro } from "../lib/money";
import { TIER_INFO } from "../lib/plans";
import { reasonText } from "../lib/seat-tasks";

export const metadata = createMetadata({
  title: "Claude plan of a member",
  description: "Payments and plan of one member.",
});

export default async function MemberPage({
  params,
}: {
  params: Promise<{ planId: string }>;
}) {
  if (!(await can("apps.claude.manage"))) redirect("/claude");
  const [plan, settings] = await Promise.all([
    params.then(({ planId }) => getPlan(planId)),
    getSettings(),
  ]);
  if (!plan) notFound();
  const row = memberRow(plan, settings.billingDay, currentDay());
  const facts = [
    ["Plan", row.plan],
    ["Access", row.access.text],
    ["Renewal", row.renewal],
    ["Seat in Claude", plan.seat ? TIER_INFO[plan.seat].name : "None"],
    ...(plan.endReason ? [["Why it ends", reasonText(plan.endReason)]] : []),
  ];
  return (
    <div className="space-y-6">
      <Link
        href="/claude/seats/members"
        className="inline-flex min-h-11 items-center text-sm font-semibold underline-offset-4 hover:underline"
      >
        Back to all members
      </Link>
      <PageTitle
        title={plan.memberName}
        description={plan.memberEmail ?? undefined}
      />
      <dl className="flex flex-wrap gap-x-10 gap-y-4">
        {facts.map(([label, text]) => (
          <div key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="font-semibold">{text}</dd>
          </div>
        ))}
      </dl>
      <section className="space-y-3.5">
        <h2 className="font-bold">Payments</h2>
        <PaymentsTable
          charges={plan.charges}
          action={(charge) =>
            isPaid(charge.status) && charge.refundStatus === null ? (
              <RefundButton
                target={{ chargeId: charge.id }}
                amount={formatEuro(charge.amountCents)}
                memberName={plan.memberName}
              />
            ) : null
          }
        />
      </section>
      {plan.status !== "ended" ? (
        <EndPlanButton planId={plan.id} memberName={plan.memberName} />
      ) : null}
    </div>
  );
}
