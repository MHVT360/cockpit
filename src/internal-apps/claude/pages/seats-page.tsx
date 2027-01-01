import Link from "next/link";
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
import {
  CompleteTaskButton,
  RefundButton,
  ReopenTaskButton,
  SaveReviewButton,
  SimulateButtons,
  SimulateDays,
} from "../components/seat-buttons";
import { SeatsHeader } from "../components/seats-header";
import { TONE_TEXT } from "../components/status-badge";
import {
  getCurrentPlans,
  getDoneTasks,
  getOpenRefunds,
  getSeatReview,
  getSettings,
  type MemberPlan,
} from "../db/queries";
import {
  addDays,
  berlinToday,
  formatDay,
  formatDayWithYear,
  formatPeriod,
  nextBillingDay,
} from "../lib/billing";
import { isInFlight, isLost } from "../lib/charges";
import { currentDay, currentTime } from "../lib/clock";
import { paymentMode } from "../lib/gocardless-gateway";
import { formatEuro } from "../lib/money";
import { seatAtRenewal } from "../lib/plan-state";
import { CHARGE_LABEL } from "../lib/plan-view";
import { type ClaudeTier, claudeTiers, TIER_INFO } from "../lib/plans";
import {
  REFUND_REASON_TEXT,
  reasonText,
  SEAT_TASK_TEXT,
} from "../lib/seat-tasks";

export const metadata = createMetadata({
  title: "Claude seats",
  description: "Seat changes to make in Claude.",
});

export default async function SeatsPage() {
  if (!(await can("apps.claude.manage"))) redirect("/claude");
  const today = currentDay();
  const settings = await getSettings();
  const renewsOn = nextBillingDay(today, settings.billingDay);
  const [plans, refunds, review, done] = await Promise.all([
    getCurrentPlans(),
    getOpenRefunds(),
    getSeatReview(renewsOn),
    getDoneTasks(new Date(currentTime().getTime() - 86_400_000)),
  ]);
  const simulated = paymentMode() === "simulated";

  const open = plans.flatMap((plan) =>
    plan.tasks
      .filter((task) => task.status === "open")
      .map((task) => ({
        plan,
        task,
        charge: plan.charges.find((charge) => charge.id === task.chargeId),
      })),
  );
  const now = open.filter(({ task }) => task.dueOn <= today);
  const later = open.filter(({ task }) => task.dueOn > today);
  const allCharges = plans.flatMap((plan) =>
    plan.charges.map((charge) => ({ plan, charge })),
  );
  const waiting = allCharges.filter(({ charge }) => isInFlight(charge.status));
  const returned = allCharges.filter(
    ({ charge }) =>
      isLost(charge.status) && charge.provided && charge.coversUntil > today,
  );
  const doneToday = done.filter(
    (task) => task.doneAt && berlinToday(task.doneAt) === today,
  );
  const inReview = today >= addDays(renewsOn, -settings.reviewDays);

  return (
    <div className="space-y-8">
      <SeatsHeader current="todo" />
      {simulated ? <SimulateDays today={formatDayWithYear(today)} /> : null}

      <Section
        title="Do now"
        note={now.length > 0 ? `${now.length} open` : "All done"}
      >
        {now.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing to do. You get an email when there is a seat to change.
          </p>
        ) : (
          <Rows
            head={["Member", "Change in Claude", "Why"]}
            rows={now.map((item) => ({
              key: item.task.id,
              cells: [
                <Member key="member" plan={item.plan} />,
                <TaskText key="task" item={item} />,
                <Why key="why" item={item} />,
              ],
              action: (
                <CompleteTaskButton
                  taskId={item.task.id}
                  memberName={item.plan.memberName}
                />
              ),
            }))}
          />
        )}
      </Section>

      {inReview ? (
        <Review plans={plans} renewsOn={renewsOn} done={review} />
      ) : null}

      {refunds.length > 0 ? (
        <Section title="Pay back" note="Works from 7 days after the debit.">
          <Rows
            head={["Member", "Why", "Amount"]}
            rows={refunds.map((refund) => ({
              key: refund.id,
              cells: [
                <Link
                  key="member"
                  href={`/claude/seats/members/${refund.planId}`}
                  className="font-semibold underline-offset-4 hover:underline"
                >
                  {refund.memberName}
                </Link>,
                <div key="why">
                  {REFUND_REASON_TEXT[refund.reason]}
                  {refund.status === "failed" ? (
                    <div className="text-destructive">
                      The last try came back. Ask the member for their bank
                      details.
                    </div>
                  ) : null}
                </div>,
                <div key="amount">
                  <div className="tabular-nums">
                    {formatEuro(refund.amountCents)}
                  </div>
                  <div className="text-muted-foreground">
                    {formatPeriod({
                      start: refund.coversFrom,
                      end: refund.coversUntil,
                    })}
                  </div>
                </div>,
              ],
              action: (
                <RefundButton
                  target={{ refundId: refund.id }}
                  amount={formatEuro(refund.amountCents)}
                  memberName={refund.memberName}
                />
              ),
            }))}
          />
        </Section>
      ) : null}

      {returned.length > 0 ? (
        <Section
          title="Payment returned after setup"
          note="Contact the member about the missing money."
        >
          <Rows
            head={["Member", "Payment", "What happens"]}
            rows={returned.map(({ plan, charge }) => ({
              key: charge.id,
              cells: [
                <Member key="member" plan={plan} />,
                <Payment key="payment" charge={charge} />,
                plan.endsOn
                  ? `The plan ends on ${formatDay(addDays(plan.endsOn, -1))}.`
                  : plan.changeOn
                    ? `The plan changes to Standard on ${formatDay(plan.changeOn)}.`
                    : "The plan goes on.",
              ],
            }))}
          />
        </Section>
      ) : null}

      {later.length > 0 ? (
        <Section
          title="Do later, after Claude renews"
          note="Not earlier, or START pays for extra days."
        >
          <Rows
            head={["Member", "Change in Claude", "Why"]}
            rows={later.map((item) => ({
              key: item.task.id,
              cells: [
                <Member key="member" plan={item.plan} />,
                <TaskText key="task" item={item} />,
                <Why key="why" item={item} />,
              ],
              action: (
                <span className="font-medium">
                  {formatDay(item.task.dueOn)}
                </span>
              ),
            }))}
          />
        </Section>
      ) : null}

      {waiting.length > 0 ? (
        <Section
          title="Waiting for payment"
          note="Do not buy seats for these yet."
        >
          <Rows
            head={["Member", "For", "Payment"]}
            rows={waiting.map(({ plan, charge }) => ({
              key: charge.id,
              cells: [
                <Member key="member" plan={plan} />,
                `${{ initial: "New plan", upgrade: "Upgrade to", renewal: "Next month," }[charge.kind]} ${TIER_INFO[charge.tier].name}`,
                <Payment key="payment" charge={charge} />,
              ],
              action:
                simulated && charge.paymentId ? (
                  <SimulateButtons
                    paymentId={charge.paymentId}
                    memberName={plan.memberName}
                  />
                ) : null,
            }))}
          />
        </Section>
      ) : null}

      {doneToday.length > 0 ? (
        <Section title="Done today" note="Undo works until midnight.">
          <Rows
            head={["Member", "Change in Claude"]}
            rows={doneToday.map((task) => ({
              key: task.id,
              cells: [
                <span key="member" className="font-semibold">
                  {task.memberName}
                </span>,
                SEAT_TASK_TEXT[task.kind].name,
              ],
              action: (
                <ReopenTaskButton
                  taskId={task.id}
                  memberName={task.memberName}
                />
              ),
            }))}
          />
        </Section>
      ) : null}

      <section className="space-y-3.5">
        <h2 className="font-bold">Seats START has in Claude today</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          {claudeTiers.map((tier) => (
            <Card key={tier} className="gap-1 px-5">
              <dt className="text-sm text-muted-foreground">
                {TIER_INFO[tier].name}
              </dt>
              <dd className="text-2xl font-bold tabular-nums">
                {plans.filter((plan) => plan.seat === tier).length}
              </dd>
            </Card>
          ))}
        </dl>
      </section>
    </div>
  );
}

type OpenTask = {
  plan: MemberPlan;
  task: MemberPlan["tasks"][number];
  charge: MemberPlan["charges"][number] | undefined;
};

/** The seats that are paid for the next month, and who loses one. */
function Review({
  plans,
  renewsOn,
  done,
}: {
  plans: MemberPlan[];
  renewsOn: string;
  done: Awaited<ReturnType<typeof getSeatReview>>;
}) {
  const seats = plans
    .filter((plan) => plan.seat)
    .map((plan) => ({ plan, next: seatAtRenewal(plan, renewsOn) }));
  const count = (tier: ClaudeTier) =>
    seats.filter(({ next }) => next.tier === tier).length;
  const standardSeats = count("standard");
  const premiumSeats = count("premium");
  const changes = seats.filter(({ next }) => next.reason !== null);
  const isDone =
    done?.standardSeats === standardSeats && done.premiumSeats === premiumSeats;
  const day = formatDay(renewsOn);
  return (
    <Section
      title={`Do before ${day}`}
      note={`Claude renews START’s seats on ${day}.`}
    >
      <Card className="flex-row flex-wrap items-center justify-between gap-4 px-5">
        <div className="min-w-0 flex-1 basis-72">
          <h3 className="font-bold">
            Set Claude to {standardSeats} Standard and {premiumSeats} Premium
            seats
          </h3>
          <p className="text-sm text-muted-foreground">
            {done && !isDone
              ? `This changed: you had set ${done.standardSeats} Standard and ${done.premiumSeats} Premium. `
              : ""}
            Every one of these seats is paid for the next month. New plans and
            upgrades come on top on {day}.
          </p>
        </div>
        {isDone ? (
          <span className="font-semibold text-green-800">Done</span>
        ) : (
          <SaveReviewButton
            renewsOn={renewsOn}
            standardSeats={standardSeats}
            premiumSeats={premiumSeats}
          />
        )}
      </Card>
      {changes.length > 0 ? (
        <Rows
          head={["Member", `From ${day}`, "Why"]}
          rows={changes.map(({ plan, next }) => ({
            key: plan.id,
            cells: [
              <Member key="member" plan={plan} />,
              SEAT_TASK_TEXT[next.tier ? "downgrade" : "remove"].name,
              next.reason ? reasonText(next.reason) : "",
            ],
          }))}
        />
      ) : null}
    </Section>
  );
}

function Member({ plan }: { plan: MemberPlan }) {
  return (
    <>
      <Link
        href={`/claude/seats/members/${plan.id}`}
        className="font-semibold underline-offset-4 hover:underline"
      >
        {plan.memberName}
      </Link>
      <div className="text-muted-foreground">{plan.memberEmail}</div>
    </>
  );
}

function TaskText({ item: { plan, task, charge } }: { item: OpenTask }) {
  const text = SEAT_TASK_TEXT[task.kind];
  return (
    <>
      <div className="font-semibold">{text.name}</div>
      <div className="text-muted-foreground">
        {text.todo(charge?.tier ?? plan.tier)}
      </div>
    </>
  );
}

function Why({ item: { plan, task, charge } }: { item: OpenTask }) {
  if (charge) return <Payment charge={charge} />;
  if (task.kind === "downgrade") return reasonText("downgraded");
  return plan.status === "ended" && plan.endReason
    ? reasonText(plan.endReason)
    : reasonText("not_confirmed");
}

function Payment({ charge }: { charge: MemberPlan["charges"][number] }) {
  const label = CHARGE_LABEL[charge.status];
  return (
    <>
      <div className="tabular-nums">
        {formatEuro(charge.amountCents)}{" "}
        <span className={TONE_TEXT[label.tone]}>{label.text}</span>
      </div>
      <div className="text-muted-foreground">
        {formatPeriod({ start: charge.coversFrom, end: charge.coversUntil })}
      </div>
    </>
  );
}

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-bold">{title}</h2>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
      {children}
    </section>
  );
}

function Rows({
  head,
  rows,
}: {
  head: string[];
  rows: { key: string; cells: React.ReactNode[]; action?: React.ReactNode }[];
}) {
  const hasAction = rows.some((row) => row.action);
  return (
    <Card className="py-0">
      <Table>
        <TableHeader>
          <TableRow>
            {head.map((title) => (
              <TableHead key={title} className="first:pl-4">
                {title}
              </TableHead>
            ))}
            {hasAction ? (
              <TableHead className="pr-4">
                <span className="sr-only">Action</span>
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key}>
              {row.cells.map((cell, index) => (
                <TableCell
                  key={head[index]}
                  className="whitespace-normal py-3 first:pl-4"
                >
                  {cell}
                </TableCell>
              ))}
              {hasAction ? (
                <TableCell className="pr-4 text-right">{row.action}</TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
