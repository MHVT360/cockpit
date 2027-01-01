import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { MyPlan } from "../db/queries";
import { formatPeriod } from "../lib/billing";
import { formatEuro } from "../lib/money";
import { CHARGE_LABEL } from "../lib/plan-view";
import { TONE_TEXT } from "./status-badge";

type Charge = MyPlan["charges"][number];

export function PaymentsTable({
  charges,
  action,
}: {
  charges: Charge[];
  action?: (charge: Charge) => React.ReactNode;
}) {
  return (
    <Card className="py-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Period</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead className="pr-4">Status</TableHead>
            {action ? (
              <TableHead className="pr-4">
                <span className="sr-only">Action</span>
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {charges.map((charge) => {
            const label =
              charge.refundStatus === "sent"
                ? { text: "Paid back", tone: "wait" as const }
                : CHARGE_LABEL[charge.status];
            return (
              <TableRow key={charge.id}>
                <TableCell className="whitespace-normal py-3 pl-4 font-medium">
                  {charge.kind === "upgrade" ? "Upgrade, " : ""}
                  {formatPeriod({
                    start: charge.coversFrom,
                    end: charge.coversUntil,
                  })}
                  {charge.feeCents > 0 ? (
                    <div className="font-normal text-muted-foreground">
                      Includes {formatEuro(charge.feeCents)} for the returned
                      debit
                    </div>
                  ) : null}
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">
                  {formatEuro(charge.amountCents)}
                </TableCell>
                <TableCell className={`pr-4 ${TONE_TEXT[label.tone]}`}>
                  {label.text}
                </TableCell>
                {action ? (
                  <TableCell className="pr-4 text-right">
                    {action(charge)}
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
