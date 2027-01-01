"use client";

import { useRouter } from "next/navigation";
import { useAction } from "next-safe-action/hooks";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { handleError } from "@/lib/utils";
import { upgradePlanAction } from "../actions/upgrade-plan";
import { formatDay, formatPeriod, type UpgradeQuote } from "../lib/billing";
import { formatEuro } from "../lib/money";

export function UpgradeCard({ quote }: { quote: UpgradeQuote }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const action = useAction(upgradePlanAction, {
    onSuccess: ({ data }) => {
      setOpen(false);
      if (data?.error) toast.error(data.error);
      router.refresh();
    },
    onError: handleError,
  });
  const amount = formatEuro(quote.amountCents);
  const start = formatDay(quote.covers.start);
  const what = quote.isDifference ? "the difference" : "the full price";
  const late = quote.startsLater && quote.accessFrom > quote.covers.start;

  return (
    <section className="space-y-3.5">
      <h2 className="text-sm font-bold">Change your plan</h2>
      <Card>
        <CardContent className="space-y-3.5">
          <div>
            <h3 className="text-sm font-bold">Upgrade to Premium</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {quote.startsLater ? `Starts on ${start}. ` : ""}
              You pay {what} of {amount} now, for {formatPeriod(quote.covers)}.
            </p>
          </div>
          <AlertDialog open={open} onOpenChange={setOpen}>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="h-11">
                Upgrade to Premium
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Upgrade to Premium?</AlertDialogTitle>
                <AlertDialogDescription>
                  You pay {amount} now, {what} for {formatPeriod(quote.covers)}.
                  We use your existing direct debit. You keep Standard until
                  Premium is ready, probably around{" "}
                  {formatDay(quote.accessFrom)}.
                  {late ? " You still pay for the full month." : ""} If your
                  plan renews, you pay {formatEuro(quote.monthlyCents)} per
                  month from {formatDay(quote.period.end)}.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={action.isPending}>
                  Go back
                </AlertDialogCancel>
                <Button
                  disabled={action.isPending}
                  onClick={() =>
                    action.execute({
                      coversFrom: quote.covers.start,
                      amountCents: quote.amountCents,
                      monthlyCents: quote.monthlyCents,
                    })
                  }
                >
                  {action.isPending
                    ? "Upgrading..."
                    : `Upgrade and pay ${amount}`}
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </CardContent>
      </Card>
    </section>
  );
}
