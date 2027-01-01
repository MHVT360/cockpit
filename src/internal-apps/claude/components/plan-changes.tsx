"use client";

import { useAction } from "next-safe-action/hooks";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { handleError } from "@/lib/utils";
import {
  changePlanAction,
  keepPlanAction,
  retryRenewalAction,
} from "../actions/change-plan";
import { addDays, type Day, formatDay, formatPeriod } from "../lib/billing";
import { formatEuro } from "../lib/money";
import type { quoteRetry } from "../lib/plan-state";
import { type ClaudeTier, TIER_INFO } from "../lib/plans";
import { ConfirmButton } from "./confirm-button";

export function CancelButton({
  day,
  keepUntil,
}: {
  day: Day;
  keepUntil: Day | null;
}) {
  return (
    <ConfirmButton
      label="Cancel plan"
      title="Cancel your Claude plan?"
      text={`Your plan ends on ${formatDay(addDays(day, -1))}.${keepUntil ? ` You can take this back until ${formatDay(keepUntil)}.` : ""} There is no refund for days left.`}
      confirmLabel="Cancel plan"
      destructive
      run={() => changePlanAction({ change: "cancel", day })}
    />
  );
}

export function DowngradeButton({
  day,
  standardCents,
}: {
  day: Day;
  standardCents: number | null;
}) {
  return (
    <ConfirmButton
      label="Downgrade to Standard"
      title="Downgrade to Standard?"
      text={`Premium stays active until ${formatDay(addDays(day, -1))}.${standardCents ? ` From ${formatDay(day)} you pay ${formatEuro(standardCents)} per month.` : ""}`}
      confirmLabel="Downgrade"
      run={() => changePlanAction({ change: "downgrade", day })}
    />
  );
}

export function RetryButton({
  quote,
}: {
  quote: NonNullable<ReturnType<typeof quoteRetry>>;
}) {
  const amount = formatEuro(quote.amountCents);
  return (
    <ConfirmButton
      label="Try again"
      title="Debit the next month again?"
      text={`We debit ${amount} for ${formatPeriod(quote.covers)} through your direct debit.${quote.feeCents > 0 ? ` This includes the fee of ${formatEuro(quote.feeCents)} for the returned debit.` : ""} Your bank needs about a week. If it confirms after ${formatDay(addDays(quote.covers.start, -1))}, your access pauses until then.`}
      confirmLabel={`Pay ${amount}`}
      run={() => retryRenewalAction({ amountCents: quote.amountCents })}
    />
  );
}

export function KeepButton({ tier }: { tier: ClaudeTier }) {
  const action = useAction(keepPlanAction, {
    onSuccess: ({ data }) => {
      if (data?.error) toast.error(data.error);
    },
    onError: handleError,
  });
  return (
    <Button
      variant="outline"
      className="h-11"
      disabled={action.isPending}
      onClick={() => action.execute()}
    >
      {action.isPending ? "Saving..." : `Keep ${TIER_INFO[tier].name}`}
    </Button>
  );
}
