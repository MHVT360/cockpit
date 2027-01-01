"use client";

import { useAction } from "next-safe-action/hooks";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { handleError } from "@/lib/utils";
import {
  completeSeatTaskAction,
  reopenSeatTaskAction,
} from "../actions/complete-seat-task";
import {
  endPlanAction,
  saveSeatReviewAction,
  sendRefundAction,
} from "../actions/manage-plans";
import { simulateDaysAction } from "../actions/simulate-day";
import { simulatePaymentAction } from "../actions/simulate-payment";
import type { Day } from "../lib/billing";
import { ConfirmButton } from "./confirm-button";

export function CompleteTaskButton({
  taskId,
  memberName,
}: {
  taskId: string;
  memberName: string;
}) {
  const action = useAction(completeSeatTaskAction, {
    onSuccess: ({ data }) => {
      if (data?.error) toast.error(data.error);
      else toast.success(`Done for ${memberName}.`);
    },
    onError: handleError,
  });
  return (
    <Button
      className="h-11"
      aria-label={`Mark as done for ${memberName}`}
      disabled={action.isPending}
      onClick={() => action.execute({ taskId })}
    >
      {action.isPending ? "Saving..." : "Mark as done"}
    </Button>
  );
}

export function SimulateButtons({
  paymentId,
  memberName,
}: {
  paymentId: string;
  memberName: string;
}) {
  const action = useAction(simulatePaymentAction, { onError: handleError });
  return (
    <div className="flex justify-end gap-2">
      {(["confirmed", "failed"] as const).map((result) => (
        <Button
          key={result}
          variant="outline"
          disabled={action.isPending}
          aria-label={`Test: payment from ${memberName} ${result}`}
          onClick={() => action.execute({ paymentId, action: result })}
        >
          {result === "confirmed" ? "Test: paid" : "Test: failed"}
        </Button>
      ))}
    </div>
  );
}

export function ReopenTaskButton({
  taskId,
  memberName,
}: {
  taskId: string;
  memberName: string;
}) {
  const action = useAction(reopenSeatTaskAction, {
    onSuccess: ({ data }) => {
      if (data?.error) toast.error(data.error);
    },
    onError: handleError,
  });
  return (
    <Button
      variant="outline"
      className="h-11"
      aria-label={`Undo for ${memberName}`}
      disabled={action.isPending}
      onClick={() => action.execute({ taskId })}
    >
      {action.isPending ? "Saving..." : "Done, undo"}
    </Button>
  );
}

export function SaveReviewButton(review: {
  renewsOn: Day;
  standardSeats: number;
  premiumSeats: number;
}) {
  const action = useAction(saveSeatReviewAction, { onError: handleError });
  return (
    <Button
      className="h-11"
      aria-label="Mark the seat count as done"
      disabled={action.isPending}
      onClick={() => action.execute(review)}
    >
      {action.isPending ? "Saving..." : "Mark as done"}
    </Button>
  );
}

export function RefundButton({
  target,
  amount,
  memberName,
}: {
  target: { refundId: string } | { chargeId: string };
  amount: string;
  memberName: string;
}) {
  return (
    <ConfirmButton
      label="Pay back"
      ariaLabel={`Pay ${amount} back to ${memberName}`}
      title={`Pay ${amount} back to ${memberName}?`}
      text="GoCardless sends the whole payment back to the member’s bank account. This cannot be undone. The plan itself does not change."
      confirmLabel={`Pay back ${amount}`}
      run={() => sendRefundAction(target)}
    />
  );
}

export function EndPlanButton({
  planId,
  memberName,
}: {
  planId: string;
  memberName: string;
}) {
  return (
    <ConfirmButton
      label="End plan now"
      title={`End the plan of ${memberName} now?`}
      text="Nothing more is debited, and you get a task to remove the member from Claude. The member gets an email. Days already used are not paid back."
      confirmLabel="End plan"
      destructive
      run={() => endPlanAction({ planId })}
    />
  );
}

/** Local test only. */
export function SimulateDays({ today }: { today: string }) {
  const action = useAction(simulateDaysAction, { onError: handleError });
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border border-dashed p-4">
      <p className="text-sm">
        <strong>Test on this computer.</strong> Today is {today}.
      </p>
      <div className="flex gap-2">
        {[1, 7].map((days) => (
          <Button
            key={days}
            variant="outline"
            disabled={action.isPending}
            onClick={() => action.execute({ days })}
          >
            {days === 1 ? "Test: next day" : `Test: ${days} days later`}
          </Button>
        ))}
      </div>
    </div>
  );
}
