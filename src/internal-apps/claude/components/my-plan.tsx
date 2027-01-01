import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { MyPlan } from "../db/queries";
import { type Day, formatPeriod, type UpgradeQuote } from "../lib/billing";
import { formatEuro } from "../lib/money";
import { CHARGE_LABEL, describePlan } from "../lib/plan-view";
import { TIER_INFO } from "../lib/plans";
import { StatusBadge, TONE_TEXT } from "./status-badge";
import { UpgradeCard } from "./upgrade-card";

export function MyPlanView({
  plan,
  today,
  accountEmail,
  upgrade,
}: {
  plan: MyPlan;
  today: Day;
  accountEmail: string | null;
  upgrade: UpgradeQuote | null;
}) {
  const { payment, access, period, notice } = describePlan(plan, today);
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
              [
                "Renewal",
                plan.term === "once" ? "Ends by itself" : "Every month",
              ],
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
          className="border border-blue-200 bg-blue-50 px-6 py-5 text-blue-950"
        >
          <h2 className="font-bold">{notice.title}</h2>
          <p className="mt-0.5 text-sm">{notice.text}</p>
        </section>
      ) : null}

      {upgrade ? <UpgradeCard quote={upgrade} /> : null}

      <section className="space-y-3.5">
        <h2 className="text-sm font-bold">Payments</h2>
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Period</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="pr-4">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plan.charges.map((charge) => {
                const label = CHARGE_LABEL[charge.status];
                return (
                  <TableRow key={charge.id}>
                    <TableCell className="whitespace-normal py-3 pl-4 font-medium">
                      {charge.kind === "upgrade" ? "Upgrade, " : ""}
                      {formatPeriod({
                        start: charge.coversFrom,
                        end: charge.coversUntil,
                      })}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatEuro(charge.amountCents)}
                    </TableCell>
                    <TableCell className={`pr-4 ${TONE_TEXT[label.tone]}`}>
                      {label.text}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      </section>
    </div>
  );
}
