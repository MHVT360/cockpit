"use client";

import { useAction } from "next-safe-action/hooks";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { handleError } from "@/lib/utils";
import { completeSeatTaskAction } from "../actions/complete-seat-task";
import { simulatePaymentAction } from "../actions/simulate-payment";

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
      else toast.success(`Done. ${memberName} gets an email.`);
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
