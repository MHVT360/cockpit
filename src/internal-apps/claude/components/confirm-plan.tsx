"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useHookFormAction } from "@next-safe-action/adapter-react-hook-form/hooks";
import { useRouter } from "next/navigation";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { handleError } from "@/lib/utils";
import { bookPlanAction } from "../actions/book-plan";
import {
  daysBetween,
  formatDay,
  formatPeriod,
  lastDayOf,
  nextBillingDay,
  type Quote,
  termEndText,
} from "../lib/billing";
import { bookingSchema } from "../lib/booking";
import { formatEuro } from "../lib/money";
import { claudeTerms, claudeTiers, TIER_INFO } from "../lib/plans";

export function ConfirmPlan({
  quote,
  failedDebitFeeCents,
  bookingOpen,
}: {
  quote: Quote;
  bookingOpen: boolean;
  failedDebitFeeCents: number;
}) {
  const [tier, setTier] = useQueryState(
    "plan",
    parseAsStringLiteral(claudeTiers).withDefault("standard"),
  );
  const [term, setTerm] = useQueryState(
    "term",
    parseAsStringLiteral(claudeTerms).withDefault("monthly"),
  );
  const { covers, period } = quote;
  const { firstCents, monthlyCents } = quote.prices[tier];
  const monthly = term === "monthly";
  const router = useRouter();
  const { form, handleSubmitWithAction, action } = useHookFormAction(
    bookPlanAction,
    zodResolver(bookingSchema),
    {
      actionProps: {
        onSuccess: ({ data }) => {
          if (data?.error) {
            toast.error(data.error);
            router.refresh();
          } else router.push("/claude");
        },
        onError: handleError,
      },
      formProps: {
        defaultValues: { agreed: false },
        // Consent covers exact amounts, so any change to them asks again.
        values: {
          tier,
          term,
          coversFrom: covers.start,
          firstCents,
          monthlyCents,
          agreed: false,
        },
      },
    },
  );
  const agreed = form.watch("agreed");
  const busy = action.isPending || action.hasNavigated;
  const lastDay = formatDay(lastDayOf(covers));
  const nextStart = formatDay(period.end);
  const followingStart = formatDay(
    nextBillingDay(period.end, Number(period.end.slice(8))),
  );
  const days = daysBetween(covers.start, covers.end);
  const totalDays = daysBetween(period.start, period.end);
  const lateAccess = quote.startsLater && quote.accessFrom > covers.start;
  const notes = [
    quote.startsLater
      ? `This month is almost over, so you pay for the next one. ${lateAccess ? "" : `Your access starts on ${formatDay(covers.start)}, once the payment is confirmed. `}We email you when your access is ready.`
      : "Your access starts when the payment is confirmed, usually after about a week. We email you.",
    termEndText(term, quote),
    ...(monthly
      ? [
          `Cancel or downgrade by ${formatDay(quote.changeBy)} and it applies from ${nextStart}. After that, it applies from ${followingStart}.`,
          "If a debit fails, your plan is not renewed.",
        ]
      : []),
    ...(failedDebitFeeCents > 0
      ? [
          `If your bank returns a debit, you pay the fee of ${formatEuro(failedDebitFeeCents)}.`,
        ]
      : []),
  ];

  return (
    <form onSubmit={handleSubmitWithAction} className="space-y-6" noValidate>
      <ToggleGroup
        type="single"
        variant="outline"
        aria-label="Plan"
        value={tier}
        onValueChange={(value) => {
          const next = claudeTiers.find((option) => option === value);
          if (next) setTier(next);
        }}
        className="w-full"
      >
        {claudeTiers.map((option) => (
          <ToggleGroupItem
            key={option}
            value={option}
            className="h-11 flex-1 font-semibold data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
          >
            {TIER_INFO[option].name}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      <fieldset>
        <legend className="mb-1 text-sm font-bold">How long?</legend>
        <RadioGroup
          value={term}
          onValueChange={(value) => {
            const next = claudeTerms.find((option) => option === value);
            if (next) setTerm(next);
          }}
          className="flex flex-wrap gap-x-7 gap-y-1"
        >
          <Label className="min-h-11 cursor-pointer font-normal">
            <RadioGroupItem value="monthly" />
            Renew every month
          </Label>
          <Label className="min-h-11 cursor-pointer font-normal">
            <RadioGroupItem value="once" />
            Only until {lastDay}
          </Label>
        </RadioGroup>
      </fieldset>

      <Card className="gap-0 divide-y py-0">
        <div className="flex items-baseline justify-between gap-4 p-5">
          <div>
            <h2 className="text-sm font-bold">You pay now</h2>
            <p className="text-sm text-muted-foreground">
              For {formatPeriod(covers)}
              {days < totalDays ? ` (${days} of ${totalDays} days)` : ""}
            </p>
          </div>
          <p className="whitespace-nowrap text-3xl font-bold tabular-nums">
            {formatEuro(firstCents)}
          </p>
        </div>
        {lateAccess ? (
          <p role="status" className="bg-muted px-5 py-4 text-sm">
            <strong>
              Your access will probably start around{" "}
              {formatDay(quote.accessFrom)}.
            </strong>{" "}
            Your bank needs about a week to confirm the payment. You still pay
            for the full month.
          </p>
        ) : null}
        {monthly ? (
          <div className="flex items-baseline justify-between gap-4 p-5">
            <div>
              <h2 className="text-sm font-bold">Then every month</h2>
              <p className="text-sm text-muted-foreground">
                Next debit on {formatDay(quote.nextDebit)}, for the month from{" "}
                {nextStart}
              </p>
            </div>
            <p className="whitespace-nowrap text-lg font-semibold tabular-nums">
              {formatEuro(monthlyCents)}
            </p>
          </div>
        ) : null}
      </Card>

      <section>
        <h2 className="text-sm font-bold">Good to know</h2>
        <ul className="mt-2.5 list-disc space-y-2 pl-5 text-sm">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </section>

      <Label className="cursor-pointer items-start gap-3 border p-4 font-normal leading-normal">
        <Checkbox
          checked={agreed}
          onCheckedChange={(checked) =>
            form.setValue("agreed", checked === true)
          }
          className="mt-0.5"
        />
        <span>
          {monthly
            ? "START Berlin may debit the Claude amounts above through my existing direct debit mandate, until I cancel."
            : "START Berlin may debit this amount once through my existing direct debit mandate."}
        </span>
      </Label>

      <div className="space-y-2.5">
        <Button
          type="submit"
          disabled={!bookingOpen || !agreed || busy}
          className="h-11 w-full"
        >
          {busy
            ? "Booking..."
            : `Book ${TIER_INFO[tier].name} and pay ${formatEuro(firstCents)}`}
        </Button>
        <p className="text-sm text-muted-foreground" role="status">
          {!bookingOpen
            ? "Booking is not open yet. Nothing will be debited."
            : agreed
              ? "You pay by direct debit. You get an email with the details."
              : "Tick the box above to continue."}
        </p>
      </div>
    </form>
  );
}
