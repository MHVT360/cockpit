"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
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

type ActionResult =
  | {
      data?: { error?: string };
      serverError?: unknown;
      validationErrors?: unknown;
    }
  | undefined;

/** A button that asks once more before it changes something. */
export function ConfirmButton({
  label,
  ariaLabel,
  title,
  text,
  confirmLabel,
  destructive = false,
  run,
}: {
  label: string;
  ariaLabel?: string;
  title: string;
  text: string;
  confirmLabel: string;
  destructive?: boolean;
  run: () => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="outline" className="h-11" aria-label={ariaLabel}>
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Go back</AlertDialogCancel>
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await run();
                if (result?.serverError || result?.validationErrors)
                  toast.error("That did not work. Please try again.");
                else if (result?.data?.error) toast.error(result.data.error);
                setOpen(false);
                router.refresh();
              })
            }
          >
            {pending ? "Saving..." : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
