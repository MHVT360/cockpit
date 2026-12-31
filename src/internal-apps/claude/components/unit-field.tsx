"use client";

import { useFormContext } from "react-hook-form";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";

export function UnitField({
  name,
  label,
  unit,
  description,
  disabled,
  decimal = true,
}: {
  name: string;
  label: string;
  unit: string;
  description?: string;
  disabled?: boolean;
  decimal?: boolean;
}) {
  const { control } = useFormContext();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className="content-start gap-1.5">
          <FormLabel>{label}</FormLabel>
          <div className="flex items-center gap-2">
            <FormControl>
              <Input
                {...field}
                // Not `disabled` on the field: that would drop its value.
                disabled={disabled}
                inputMode={decimal ? "decimal" : "numeric"}
                autoComplete="off"
                className="h-11 w-24 sm:w-28"
              />
            </FormControl>
            <span className="whitespace-nowrap text-sm text-muted-foreground">
              {unit}
            </span>
          </div>
          {description ? (
            <FormDescription>{description}</FormDescription>
          ) : null}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
