import { redirect } from "next/navigation";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createMetadata } from "@/lib/metadata";
import { can } from "@/lib/permissions/server";
import { PageTitle } from "../components/page-title";
import {
  CompleteTaskButton,
  SimulateButtons,
} from "../components/seat-buttons";
import { TONE_TEXT } from "../components/status-badge";
import { getSeatOverview, type SeatCharge } from "../db/queries";
import { berlinToday, formatDay, formatPeriod } from "../lib/billing";
import { isInFlight, isLost, isPaid } from "../lib/charges";
import { paymentMode } from "../lib/gocardless-gateway";
import { formatEuro } from "../lib/money";
import { CHARGE_LABEL } from "../lib/plan-view";
import { claudeTiers, TIER_INFO } from "../lib/plans";

export const metadata = createMetadata({
  title: "Claude seats",
  description: "Seat changes to make in Claude.",
});

export default async function SeatsPage() {
  if (!(await can("apps.claude.manage"))) redirect("/claude");
  const { charges, seats } = await getSeatOverview();
  const today = berlinToday();
  const simulated = paymentMode() === "simulated";
  const open = charges.filter((charge) => charge.taskStatus === "open");
  const now = open.filter((charge) => (charge.dueOn ?? today) <= today);
  const later = open.filter((charge) => (charge.dueOn ?? today) > today);
  const returned = charges.filter(
    (charge) => isLost(charge.status) && charge.taskStatus === "done",
  );
  const waiting = charges.filter(
    (charge) =>
      isInFlight(charge.status) ||
      // Paid, but the plan it builds on is not paid yet.
      (isPaid(charge.status) &&
        charge.kind !== "renewal" &&
        !charge.taskId &&
        charge.planStatus !== "ended"),
  );

  return (
    <div className="space-y-8">
      <PageTitle
        title="Claude seats"
        description="Make each change in Claude, then mark it as done here. The member gets an email."
      />
      <Section
        title="Do now"
        note={now.length > 0 ? `${now.length} open` : "All done"}
        empty="Nothing to do. You get an email when a payment is confirmed."
        charges={now}
        action={(charge) =>
          charge.taskId ? (
            <CompleteTaskButton
              taskId={charge.taskId}
              memberName={charge.memberName}
            />
          ) : null
        }
      />
      {returned.length > 0 ? (
        <Section
          title="Payment returned after setup"
          note="Contact the member and decide whether the seat stays."
          charges={returned}
        />
      ) : null}
      {later.length > 0 ? (
        <Section
          title="Do later, after Claude renews"
          note="Not earlier, or START pays for extra days."
          charges={later}
          action={(charge) => (
            <span className="font-medium">
              {charge.dueOn ? formatDay(charge.dueOn) : ""}
            </span>
          )}
        />
      ) : null}
      {waiting.length > 0 ? (
        <Section
          title="Waiting for payment"
          note="Do not buy these seats yet."
          charges={waiting}
          action={(charge) =>
            simulated && charge.paymentId && isInFlight(charge.status) ? (
              <SimulateButtons
                paymentId={charge.paymentId}
                memberName={charge.memberName}
              />
            ) : null
          }
        />
      ) : null}
      <section className="space-y-3.5">
        <h2 className="font-bold">Seats in use</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          {claudeTiers.map((tier) => (
            <Card key={tier} className="gap-1 px-5">
              <dt className="text-sm text-muted-foreground">
                {TIER_INFO[tier].name}
              </dt>
              <dd className="text-2xl font-bold tabular-nums">
                {seats.filter((seat) => seat.tier === tier).length}
              </dd>
            </Card>
          ))}
        </dl>
      </section>
    </div>
  );
}

function Section({
  title,
  note,
  empty,
  charges,
  action,
}: {
  title: string;
  note: string;
  empty?: string;
  charges: SeatCharge[];
  action?: (charge: SeatCharge) => React.ReactNode;
}) {
  return (
    <section className="space-y-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-bold">{title}</h2>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
      {charges.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Member</TableHead>
                <TableHead>Change in Claude</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead className="pr-4">
                  <span className="sr-only">Action</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {charges.map((charge) => {
                const label = CHARGE_LABEL[charge.status];
                const upgrade = charge.kind === "upgrade";
                const name = TIER_INFO[charge.tier].name;
                return (
                  <TableRow key={charge.id}>
                    <TableCell className="py-3 pl-4">
                      <div className="font-semibold">{charge.memberName}</div>
                      <div className="text-muted-foreground">
                        {charge.memberEmail}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <div className="font-semibold">
                        {upgrade ? "Standard to Premium" : `New ${name} plan`}
                      </div>
                      <div className="text-muted-foreground">
                        {upgrade
                          ? "Replace the Standard seat with Premium"
                          : `Buy 1 ${name} seat and invite the member`}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="tabular-nums">
                        {formatEuro(charge.amountCents)}{" "}
                        <span className={TONE_TEXT[label.tone]}>
                          {label.text}
                        </span>
                      </div>
                      <div className="text-muted-foreground">
                        {formatPeriod({
                          start: charge.coversFrom,
                          end: charge.coversUntil,
                        })}
                      </div>
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      {action?.(charge)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </section>
  );
}
