import type { ClaudeTier } from "./plans";

/** What a seat costs START. Percentages are whole numbers: 10 means 10 %. */
export type CostAssumptions = {
  standardUsd: number;
  premiumUsd: number;
  usdPerEur: number;
  exchangeBufferPct: number;
  cardFeePct: number;
  vatPct: number;
  unusedSeatsPct: number;
  reservePct: number;
  failedDebitsPct: number;
  failedDebitEur: number;
};

export const DEFAULT_ASSUMPTIONS: CostAssumptions = {
  standardUsd: 8,
  premiumUsd: 40,
  usdPerEur: 1.069,
  exchangeBufferPct: 10,
  cardFeePct: 2,
  vatPct: 19,
  unusedSeatsPct: 0,
  reservePct: 5,
  failedDebitsPct: 2,
  failedDebitEur: 5,
};

const plus = (percent: number) => 1 + percent / 100;

/** GoCardless: 1 % + 0.20 €, at most 1 €, before VAT. */
export function debitFeeEur(priceCents: number) {
  return Math.min(1, 0.2 + priceCents / 10_000);
}

/** Monthly cost of one seat in cents, rounded up so a price never falls short. */
export function seatCostCents(
  tier: ClaudeTier,
  priceCents: number,
  a: CostAssumptions,
) {
  const usd = tier === "standard" ? a.standardUsd : a.premiumUsd;
  const claude =
    (usd / a.usdPerEur) *
    plus(a.exchangeBufferPct) *
    plus(a.cardFeePct) *
    plus(a.vatPct) *
    plus(a.unusedSeatsPct) *
    plus(a.reservePct);
  const debits =
    (debitFeeEur(priceCents) + (a.failedDebitsPct / 100) * a.failedDebitEur) *
    plus(a.vatPct);
  // Trim floating point noise before rounding up.
  return Math.ceil(Number(((claude + debits) * 100).toFixed(6)));
}

export function coversCost(
  tier: ClaudeTier,
  priceCents: number,
  assumptions: CostAssumptions,
) {
  return priceCents >= seatCostCents(tier, priceCents, assumptions);
}
