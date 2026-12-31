import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { BookingBlocker } from "../lib/eligibility";

export function BookingNotice({ blocker }: { blocker: BookingBlocker }) {
  const noMandate = blocker === "no_mandate";
  return (
    <Card role="status">
      <CardContent className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="font-semibold">
            {noMandate
              ? "Set up your direct debit first"
              : "Only for members and Supporting Alumni"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {noMandate
              ? "Claude is paid through the same direct debit as your membership fee. You can book a plan once it is set up."
              : "You can book a plan once your membership is active."}
          </p>
        </div>
        <Button asChild variant="outline" className="h-11">
          <Link href="/membership">Go to my membership</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
