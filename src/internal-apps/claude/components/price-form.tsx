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
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { cn, handleError } from "@/lib/utils";
import { savePricesAction } from "../actions/save-prices";
import { formatEuro } from "../lib/money";
import { claudeTiers, TIER_INFO } from "../lib/plans";
import {
  assumptionFields,
  checkPrice,
  type PriceFormValues,
  priceFormSchema,
} from "../lib/prices";
import { UnitField } from "./unit-field";

export function PriceForm({
  canEdit,
  startOptions,
  defaults,
}: {
  canEdit: boolean;
  startOptions: { value: string; label: string }[];
  defaults: Omit<PriceFormValues, "effectiveFrom">;
}) {
  const { form, handleSubmitWithAction, action } = useHookFormAction(
    savePricesAction,
    zodResolver(priceFormSchema),
    {
      actionProps: {
        onSuccess: () => toast.success("Prices saved."),
        onError: handleError,
      },
      formProps: {
        mode: "onChange",
        defaultValues: { ...defaults, effectiveFrom: startOptions[0]?.value },
      },
    },
  );
  const [standard, premium, assumptions, effectiveFrom] = useWatch({
    control: form.control,
    name: ["standard", "premium", "assumptions", "effectiveFrom"],
  });
  const checks = claudeTiers.map((tier) => ({
    tier,
    check: checkPrice(tier, { standard, premium, assumptions }),
  }));
  const incomplete = checks.some(({ check }) => !check);
  const below = checks.filter(({ check }) => check && !check.covered);
  const startLabel = startOptions.find(
    (option) => option.value === effectiveFrom,
  )?.label;
  const blocked = incomplete || below.length > 0;
  const summary = incomplete
    ? {
        title: "A value is missing",
        text: "Check the numbers above to save.",
      }
    : below.length > 0
      ? {
          title: `${below.map(({ tier }) => TIER_INFO[tier].name).join(" and ")} ${below.length > 1 ? "are" : "is"} below cost`,
          text: "You can save once the price covers the cost.",
        }
      : {
          title: `New prices apply from ${startLabel}`,
          text: "They apply to everyone from that day.",
        };

  return (
    <Form {...form}>
      <form onSubmit={handleSubmitWithAction} className="space-y-8" noValidate>
        <section className="space-y-3.5">
          <h2 className="font-bold">Price per month</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {checks.map(({ tier, check }) => (
              <Card key={tier}>
                <CardContent className="space-y-3.5">
                  <UnitField
                    name={tier}
                    label={TIER_INFO[tier].name}
                    unit="€"
                    disabled={!canEdit}
                  />
                  <p className="flex justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">
                      Cost for START
                    </span>
                    <span className="font-semibold tabular-nums">
                      {check ? formatEuro(check.costCents) : "–"}
                    </span>
                  </p>
                  {check?.covered ? (
                    <p className="text-sm font-semibold text-green-800 dark:text-green-400">
                      Covers the cost, {formatEuro(check.marginCents)} left
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        <section className="space-y-3.5">
          <div>
            <h2 className="font-bold">What the cost is based on</h2>
            <p className="text-sm text-muted-foreground">
              Change a value and the cost above updates. GoCardless fees are
              included.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {assumptionFields.map((field) => (
              <UnitField
                key={field.name}
                name={`assumptions.${field.name}`}
                label={field.label}
                unit={field.unit}
                disabled={!canEdit}
              />
            ))}
          </div>
        </section>

        {canEdit ? (
          <Card className={cn(blocked && "border-destructive/40")}>
            <CardContent className="flex flex-wrap items-end justify-between gap-4">
              <div role="status" className="min-w-0 flex-1 basis-72">
                <h3 className="font-bold">{summary.title}</h3>
                <p className="text-sm text-muted-foreground">{summary.text}</p>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <FormField
                  control={form.control}
                  name="effectiveFrom"
                  render={({ field }) => (
                    <FormItem className="gap-1.5">
                      <FormLabel>Applies from</FormLabel>
                      <FormControl>
                        <NativeSelect {...field} className="h-11">
                          {startOptions.map((option) => (
                            <NativeSelectOption
                              key={option.value}
                              value={option.value}
                            >
                              {option.label}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button
                  type="submit"
                  className="h-11"
                  disabled={blocked || action.isPending}
                >
                  {action.isPending ? "Saving..." : "Save prices"}
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <p className="text-sm text-muted-foreground">
            Only the Head of Operations and Super Admins can change prices.
          </p>
        )}
      </form>
    </Form>
  );
}
