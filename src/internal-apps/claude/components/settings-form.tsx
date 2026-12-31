"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useHookFormAction } from "@next-safe-action/adapter-react-hook-form/hooks";
import { useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Form } from "@/components/ui/form";
import { handleError } from "@/lib/utils";
import { saveSettingsAction } from "../actions/save-settings";
import {
  addDays,
  type Day,
  formatDayWithYear,
  priceStartOptions,
} from "../lib/billing";
import {
  type SettingsFormValues,
  settingsFormSchema,
  settingsFromForm,
} from "../lib/settings";
import { UnitField } from "./unit-field";

export function SettingsForm({
  canEdit,
  today,
  defaults,
}: {
  canEdit: boolean;
  today: Day;
  defaults: SettingsFormValues;
}) {
  const { form, handleSubmitWithAction, action } = useHookFormAction(
    saveSettingsAction,
    zodResolver(settingsFormSchema),
    {
      actionProps: {
        onSuccess: ({ input }) => {
          form.reset(input);
          toast.success("Settings saved.");
        },
        onError: handleError,
      },
      formProps: { mode: "onChange", defaultValues: defaults },
    },
  );
  const values = useWatch({ control: form.control }) as SettingsFormValues;
  const valid = settingsFormSchema.safeParse(values);
  const example = valid.success ? settingsFromForm(valid.data) : null;
  // The next month that members can still change.
  const billing = example
    ? priceStartOptions(today, example, true, 1)[0]
    : null;

  return (
    <Form {...form}>
      <form onSubmit={handleSubmitWithAction} className="space-y-6" noValidate>
        <div className="grid gap-6 sm:grid-cols-2">
          <UnitField
            name="billingDay"
            label="Billing day"
            unit="of each month"
            description="The day Claude renews START’s seats."
            decimal={false}
            disabled={!canEdit}
          />
          <UnitField
            name="changeCutoffDays"
            label="Cancel or downgrade"
            unit="days before"
            description="Later changes apply one month later."
            decimal={false}
            disabled={!canEdit}
          />
          <UnitField
            name="debitLeadDays"
            label="Debit the next month"
            unit="days before"
            description="Early enough for banks to confirm the payment."
            decimal={false}
            disabled={!canEdit}
          />
          <UnitField
            name="failedDebitFee"
            label="Fee for a returned debit"
            unit="€"
            description="Paid by the member. 0 means START pays it."
            disabled={!canEdit}
          />
        </div>
        {example && billing ? (
          <Card>
            <CardContent>
              <h2 className="font-bold">Next deadlines with these settings</h2>
              <dl className="mt-3 grid gap-4 text-sm sm:grid-cols-3">
                {[
                  [
                    "Last day to cancel or downgrade",
                    addDays(billing, -example.changeCutoffDays),
                  ],
                  ["Debit", addDays(billing, -example.debitLeadDays)],
                  ["Claude renews", billing],
                ].map(([label, day]) => (
                  <div key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="font-semibold">{formatDayWithYear(day)}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        ) : null}
        {canEdit ? (
          <Button
            type="submit"
            className="h-11"
            disabled={!example || !form.formState.isDirty || action.isPending}
          >
            {action.isPending ? "Saving..." : "Save settings"}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">
            Only the Head of Operations and Super Admins can change settings.
          </p>
        )}
      </form>
    </Form>
  );
}
