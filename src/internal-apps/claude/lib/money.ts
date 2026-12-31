const euro = new Intl.NumberFormat("de-DE", {
  style: "currency",
  currency: "EUR",
});

export function formatEuro(cents: number) {
  return euro.format(cents / 100);
}

/** Accepts "11", "11,5" and "11.50". Returns null for anything else. */
export function parseDecimal(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  return /^\d{1,6}(\.\d{1,4})?$/.test(normalized) ? Number(normalized) : null;
}

/** Cents, or null if the text is not an amount with at most two decimals. */
export function parseEuro(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * 100);
}

export function decimalInput(value: number, minimumFractionDigits = 0) {
  return value.toLocaleString("de-DE", {
    minimumFractionDigits,
    maximumFractionDigits: 4,
    useGrouping: false,
  });
}
