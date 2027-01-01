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
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { handleError } from "@/lib/utils";
import { upgradePlanAction } from "../actions/upgrade-plan";
import {
  formatDay,
  formatPeriod,
  lastDayOf,
  type UpgradeQuote,
} from "../lib/billing";
import { formatEuro } from "../lib/money";
import type { ClaudeTerm } from "../lib/plans";

export function UpgradeCard({
  quote,
  renews,
}: {
  quote: UpgradeQuote;
  /** False for a plan that ends by itself: then Premium ends with it. */
  renews: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState<ClaudeTerm>(renews ? "monthly" : "once");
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
                Premium is ready, probably around {formatDay(quote.accessFrom)}.
                {late ? " You still pay for the full month." : ""}
                {renews
                  ? ""
                  : ` Your plan ends on ${formatDay(lastDayOf(quote.covers))} by itself.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            {renews ? (
              <RadioGroup
                aria-label="How long do you want Premium?"
                value={term}
                onValueChange={(value) =>
                  setTerm(value === "once" ? "once" : "monthly")
                }
                className="gap-1"
              >
                <Label className="min-h-11 cursor-pointer font-normal">
                  <RadioGroupItem value="monthly" />
                  Every month, {formatEuro(quote.monthlyCents)} from{" "}
                  {formatDay(quote.period.end)}
                </Label>
                <Label className="min-h-11 cursor-pointer font-normal">
                  <RadioGroupItem value="once" />
                  Only until {formatDay(lastDayOf(quote.covers))}, then Standard
                  again
                </Label>
              </RadioGroup>
            ) : null}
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
                    term,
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
  );
}
