"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useHookFormAction } from "@next-safe-action/adapter-react-hook-form/hooks";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Form, FormField, FormItem, FormLabel } from "@/components/ui/form";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { handleError } from "@/lib/utils";
import { saveInvoiceAction } from "../actions/manage-plans";
import type { Day } from "../lib/billing";
import { invoiceSchema } from "../lib/invoices";
import { UnitField } from "./unit-field";

export function InvoiceForm({
  months,
}: {
  months: { value: Day; label: string }[];
}) {
  const { form, handleSubmitWithAction, action } = useHookFormAction(
    saveInvoiceAction,
    zodResolver(invoiceSchema),
    {
      actionProps: {
        onSuccess: () => {
          form.resetField("amount");
          toast.success("Invoice saved.");
        },
        onError: handleError,
      },
      formProps: {
        defaultValues: { renewsOn: months[0]?.value ?? "", amount: "" },
      },
    },
  );
  return (
    <Form {...form}>
      <form
        onSubmit={handleSubmitWithAction}
        className="grid items-start gap-4 sm:grid-cols-3"
        noValidate
      >
        <FormField
          control={form.control}
          name="renewsOn"
          render={({ field }) => (
            <FormItem>
              <FormLabel htmlFor="invoice-month">Month</FormLabel>
              <NativeSelect id="invoice-month" className="w-full" {...field}>
                {months.map((month) => (
                  <NativeSelectOption key={month.value} value={month.value}>
                    {month.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </FormItem>
          )}
        />
        <UnitField
          name="amount"
          label="Invoice total"
          unit="€"
          description="With VAT, as charged to START."
        />
        <Button
          type="submit"
          className="h-11 sm:mt-6"
          disabled={action.isPending}
        >
          {action.isPending ? "Saving..." : "Save invoice"}
        </Button>
      </form>
    </Form>
  );
}
