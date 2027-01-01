"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useHookFormAction } from "@next-safe-action/adapter-react-hook-form/hooks";
import { useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
} from "@/components/ui/form";
import { Switch } from "@/components/ui/switch";
import { handleError } from "@/lib/utils";
import { saveSettingsAction } from "../actions/save-settings";
import {
  addDays,
  type Day,
  formatDayWithYear,
  priceStartOptions,
} from "../lib/billing";
import type { PaymentMode } from "../lib/gocardless-gateway";
import {
  type SettingsFormValues,
  settingsFormSchema,
  settingsFromForm,
} from "../lib/settings";
import { UnitField } from "./unit-field";

const MODE_TEXT: Record<PaymentMode, string> = {
  simulated: "Test on this computer: payments are only simulated.",
  sandbox: "GoCardless test environment: no real money moves.",
  live: "Real money: GoCardless debits members’ bank accounts.",
  missing_key: "GoCardless is not connected, so nobody can book yet.",
};

export function SettingsForm({
  canEdit,
  today,
  mode,
  defaults,
}: {
  canEdit: boolean;
  today: Day;
  mode: PaymentMode;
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
        <FormField
          control={form.control}
          name="debitsEnabled"
          render={({ field }) => (
            <FormItem className="flex items-center justify-between gap-4 border p-4">
              <div className="space-y-1">
                <FormLabel>Bookings and debits</FormLabel>
                <FormDescription>
                  {field.value
                    ? "On: members can book and are debited."
                    : "Off: nobody can book and nobody is debited."}{" "}
                  {MODE_TEXT[mode]}
                </FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  disabled={!canEdit}
                />
              </FormControl>
            </FormItem>
          )}
        />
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
