import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { MyPlan } from "../db/queries";
import {
  addDays,
  type Day,
  formatDay,
  type UpgradeQuote,
} from "../lib/billing";
import { formatEuro } from "../lib/money";
import type { quoteRetry } from "../lib/plan-state";
import type { describePlan, Tone } from "../lib/plan-view";
import { TIER_INFO } from "../lib/plans";
import { PaymentsTable } from "./payments-table";
import {
  CancelButton,
  DowngradeButton,
  KeepButton,
  RetryButton,
} from "./plan-changes";
import { StatusBadge } from "./status-badge";
import { UpgradeCard } from "./upgrade-card";

const NOTICE_TONE: Record<Tone, string> = {
  good: "border-green-200 bg-green-50 text-green-950",
  wait: "border-blue-200 bg-blue-50 text-blue-950",
  bad: "border-red-200 bg-red-50 text-red-950",
};

/** What the member can change today. Empty parts are not offered. */
export type PlanOptions = {
  upgrade: UpgradeQuote | null;
  /** Day a cancellation or downgrade applies from. */
  changeDay: Day | null;
  /** Last day to take a cancellation back. */
  keepUntil: Day | null;
  downgrade: boolean;
  standardCents: number | null;
  retry: ReturnType<typeof quoteRetry>;
};

export function MyPlanView({
  plan,
  view,
  options,
  accountEmail,
}: {
  plan: MyPlan;
  view: ReturnType<typeof describePlan>;
  options: PlanOptions;
  accountEmail: string | null;
}) {
  const { payment, access, period, nextDebit, notice } = view;
  const { upgrade, changeDay, downgrade, standardCents, retry } = options;
  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="space-y-5">
          <div className="space-y-3.5">
            <div className="flex flex-wrap gap-2">
              <StatusBadge tone={payment.tone}>
                Payment: {payment.text}
              </StatusBadge>
              <StatusBadge tone={access.tone}>
                Access: {access.text}
              </StatusBadge>
            </div>
            <h1 className="text-2xl font-black uppercase tracking-tight sm:text-3xl">
              Claude {TIER_INFO[plan.tier].name}
            </h1>
          </div>
          <dl className="flex flex-wrap gap-x-10 gap-y-4">
            {[
              [period.label, period.text],
              ["Next debit", nextDebit],
              ["Claude account", accountEmail ?? "No email yet"],
            ].map(([label, text]) => (
              <div key={label} className="min-w-0">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="break-words font-semibold">{text}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      {notice ? (
        <section
          role="status"
          className={`flex flex-wrap items-center justify-between gap-4 border px-6 py-5 ${NOTICE_TONE[notice.tone]}`}
        >
          <div className="min-w-0 flex-1 basis-72">
            <h2 className="font-bold">{notice.title}</h2>
            <p className="mt-0.5 text-sm">{notice.text}</p>
          </div>
          {notice.action === "keep" ? <KeepButton tier={plan.tier} /> : null}
          {notice.action === "retry" && retry ? (
            <RetryButton quote={retry} />
          ) : null}
          {notice.action === "mandate" ? (
            <Button asChild variant="outline" className="h-11">
              <Link href="/membership">Set up direct debit</Link>
            </Button>
          ) : null}
        </section>
      ) : null}

      {upgrade || changeDay ? (
        <section className="space-y-3.5">
          <div>
            <h2 className="text-sm font-bold">Change your plan</h2>
            {plan.term === "monthly" && !plan.endsOn ? (
              <p className="text-sm text-muted-foreground">
                If you change nothing, your plan renews by itself.
              </p>
            ) : null}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {upgrade ? (
              <UpgradeCard
                quote={upgrade}
                renews={plan.term === "monthly" && !plan.endsOn}
              />
            ) : null}
            {downgrade && changeDay ? (
              <OptionCard
                title="Downgrade to Standard"
                text={`${standardCents ? `${formatEuro(standardCents)} per month from ${formatDay(changeDay)}. ` : ""}You keep Premium until then.`}
              >
                <DowngradeButton
                  day={changeDay}
                  standardCents={standardCents}
                />
              </OptionCard>
            ) : null}
            {changeDay ? (
              <OptionCard
                title="Cancel plan"
                text={`You can use Claude until ${formatDay(addDays(changeDay, -1))}. There is no refund for days left.`}
              >
                <CancelButton day={changeDay} keepUntil={options.keepUntil} />
              </OptionCard>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="space-y-3.5">
        <h2 className="text-sm font-bold">Payments</h2>
        <PaymentsTable charges={plan.charges} />
      </section>
    </div>
  );
}

function OptionCard({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="flex h-full flex-col gap-3.5">
        <div>
          <h3 className="text-sm font-bold">{title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{text}</p>
        </div>
        <div className="mt-auto">{children}</div>
      </CardContent>
    </Card>
  );
}
