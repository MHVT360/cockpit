import { z } from "zod";
import {
  type CostAssumptions,
  coversCost,
  DEFAULT_ASSUMPTIONS,
  seatCostCents,
} from "./costs";
import { decimalInput, formatEuro, parseDecimal, parseEuro } from "./money";
import { type ClaudeTier, claudeTiers, TIER_INFO } from "./plans";

export const assumptionFields = [
  { name: "standardUsd", label: "Claude Standard", unit: "$" },
  { name: "premiumUsd", label: "Claude Premium", unit: "$" },
  { name: "usdPerEur", label: "Exchange rate", unit: "$ per €" },
  { name: "exchangeBufferPct", label: "Exchange rate buffer", unit: "%" },
  { name: "cardFeePct", label: "Card fee", unit: "%" },
  { name: "vatPct", label: "VAT", unit: "%" },
  { name: "unusedSeatsPct", label: "Unused seats", unit: "%" },
  { name: "reservePct", label: "Reserve", unit: "%" },
  { name: "failedDebitsPct", label: "Failed debits", unit: "%" },
  { name: "failedDebitEur", label: "Cost per failed debit", unit: "€" },
] as const satisfies readonly {
  name: keyof CostAssumptions;
  label: string;
  unit: string;
}[];

const price = z.string().refine((value) => (parseEuro(value) ?? 0) > 0, {
  message: "Enter an amount, like 11,00.",
});
const number = z.string().refine((value) => parseDecimal(value) !== null, {
  message: "Enter a number.",
});
const positive = number.refine((value) => parseDecimal(value) !== 0, {
  message: "Must be more than 0.",
});

/** Text inputs, so "11,00" works on every keyboard. Shared by form and server. */
export const priceFormSchema = z
  .object({
    standard: price,
    premium: price,
    effectiveFrom: z.iso.date(),
    assumptions: z.object({
      standardUsd: positive,
      premiumUsd: positive,
      usdPerEur: positive,
      exchangeBufferPct: number,
      cardFeePct: number,
      vatPct: number,
      unusedSeatsPct: number,
      reservePct: number,
      failedDebitsPct: number,
      failedDebitEur: number,
    }),
  })
  .superRefine((values, ctx) => {
    for (const tier of claudeTiers) {
      const check = checkPrice(tier, values);
      if (check && !check.covered)
        ctx.addIssue({
          code: "custom",
          path: [tier],
          message: `${TIER_INFO[tier].name} is ${formatEuro(-check.marginCents)} below cost.`,
        });
    }
  });

export type PriceFormValues = z.infer<typeof priceFormSchema>;

export function parseAssumptions(
  values: PriceFormValues["assumptions"],
): CostAssumptions | null {
  const parsed = { ...DEFAULT_ASSUMPTIONS };
  for (const { name } of assumptionFields) {
    const value = parseDecimal(values[name]);
    if (value === null) return null;
    parsed[name] = value;
  }
  return parsed.usdPerEur > 0 ? parsed : null;
}

/** Null while one of the inputs is not a number. */
export function checkPrice(
  tier: ClaudeTier,
  values: Pick<PriceFormValues, "standard" | "premium" | "assumptions">,
) {
  const priceCents = parseEuro(values[tier]);
  const assumptions = parseAssumptions(values.assumptions);
  if (priceCents === null || !assumptions) return null;
  const costCents = seatCostCents(tier, priceCents, assumptions);
  return {
    costCents,
    marginCents: priceCents - costCents,
    covered: coversCost(tier, priceCents, assumptions),
  };
}

export function assumptionInputs(
  assumptions: CostAssumptions,
): PriceFormValues["assumptions"] {
  const inputs = {} as PriceFormValues["assumptions"];
  for (const { name, unit } of assumptionFields)
    inputs[name] = decimalInput(
      assumptions[name],
      unit === "$" || unit === "€" ? 2 : 0,
    );
  return inputs;
}
