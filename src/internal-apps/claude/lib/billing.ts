import type { ClaudeTerm } from "./plans";
import type { ClaudeSettings } from "./settings";

/**
 * Calendar days as "YYYY-MM-DD". Billing never needs a time of day, and plain
 * dates cannot shift across time zones.
 */
export type Day = string;

const MS_PER_DAY = 86_400_000;
const toMs = (day: Day) => Date.parse(`${day}T00:00:00Z`);
const toDay = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);

const berlinDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
});

export function berlinToday(now = new Date()): Day {
  return berlinDay.format(now);
}

export function addDays(day: Day, days: number): Day {
  return toDay(toMs(day) + days * MS_PER_DAY);
}

export function daysBetween(from: Day, to: Day) {
  return Math.round((toMs(to) - toMs(from)) / MS_PER_DAY);
}

/** First billing day after `day`. */
export function nextBillingDay(day: Day, billingDay: number): Day {
  const [year, month, date] = day.split("-").map(Number);
  // `month` is 1-based, so passing it on unchanged means "next month" here.
  return toDay(
    Date.UTC(year, date < billingDay ? month - 1 : month, billingDay),
  );
}

/** The last billing days up to `today`, newest first. */
export function pastBillingDays(today: Day, billingDay: number, count: number) {
  const [year, month] = nextBillingDay(today, billingDay)
    .split("-")
    .map(Number);
  return Array.from({ length: count }, (_, index) =>
    toDay(Date.UTC(year, month - 2 - index, billingDay)),
  );
}

/** `end` is the next billing day, so it is not part of the period. */
export type Period = { start: Day; end: Day };

export function periodContaining(day: Day, billingDay: number): Period {
  const end = nextBillingDay(day, billingDay);
  const [year, month] = end.split("-").map(Number);
  return { start: toDay(Date.UTC(year, month - 2, billingDay)), end };
}

export function lastDayOf(period: Period): Day {
  return addDays(period.end, -1);
}

/** Share of a monthly price for the days from `from` to the end of the period. */
export function prorate(monthlyCents: number, from: Day, period: Period) {
  const remaining = daysBetween(from, period.end);
  const total = daysBetween(period.start, period.end);
  return Math.round((monthlyCents * remaining) / total);
}

export type PriceVersion = { effectiveFrom: Day };

/**
 * The price that applies on `day`. Expects newest changes first, so the first
 * row for a date is the one that counts.
 */
export function priceOn<T extends PriceVersion>(
  prices: readonly T[],
  day: Day,
): T | undefined {
  let current: T | undefined;
  for (const price of prices) {
    if (price.effectiveFrom > day) continue;
    if (!current || price.effectiveFrom > current.effectiveFrom)
      current = price;
  }
  return current;
}

/** How long a direct debit usually takes until the bank confirms it. */
export const CONFIRMATION_DAYS = 7;

export type Schedule = {
  /** What the first payment covers. */
  covers: Period;
  /** The whole billing period that `covers` is part of. */
  period: Period;
  /** True when the next month is already being debited. */
  startsLater: boolean;
  /**
   * Expected first day of access. Later than `covers.start` when the debit is
   * not confirmed in time.
   */
  accessFrom: Day;
  /** Debit for the period after `covers`. */
  nextDebit: Day;
  /** Last day on which a cancellation takes effect at the end of `covers`. */
  changeBy: Day;
};

/**
 * What someone who books today pays for. A debit takes about a week to confirm,
 * so close to the billing day a plan starts with the next full period instead:
 * otherwise members would pay for days on which they cannot have access yet.
 */
export function scheduleBooking(today: Day, s: ClaudeSettings): Schedule {
  const current = periodContaining(today, s.billingDay);
  const startsLater = today >= addDays(current.end, -s.debitLeadDays);
  const period = startsLater
    ? periodContaining(current.end, s.billingDay)
    : current;
  const confirmed = addDays(today, CONFIRMATION_DAYS);
  const start = startsLater ? period.start : today;
  return {
    covers: { start, end: period.end },
    period,
    startsLater,
    accessFrom: confirmed > start ? confirmed : start,
    nextDebit: addDays(period.end, -s.debitLeadDays),
    changeBy: addDays(period.end, -s.changeCutoffDays),
  };
}

export type TierPrices = PriceVersion & {
  standardCents: number;
  premiumCents: number;
};

export type Quote = Schedule & {
  prices: Record<
    "standard" | "premium",
    { firstCents: number; monthlyCents: number }
  >;
};

/** Null while there is no price for the first period. */
export function quoteBooking(
  today: Day,
  settings: ClaudeSettings,
  prices: readonly TierPrices[],
): Quote | null {
  const schedule = scheduleBooking(today, settings);
  const first = priceOn(prices, schedule.covers.start);
  const following = priceOn(prices, schedule.period.end);
  if (!first || !following) return null;
  const forTier = (key: "standardCents" | "premiumCents") => ({
    firstCents: prorate(first[key], schedule.covers.start, schedule.period),
    monthlyCents: following[key],
  });
  return {
    ...schedule,
    prices: {
      standard: forTier("standardCents"),
      premium: forTier("premiumCents"),
    },
  };
}

export type UpgradeQuote = Schedule & {
  amountCents: number;
  /** False when nothing else is paid for that month, so the full price is due. */
  isDifference: boolean;
  /** Price of Premium for the period after `covers`. */
  monthlyCents: number;
};

/**
 * Upgrading uses the same dates as a new booking. Close to the billing day,
 * Premium therefore starts with the next month. A plan that renews already pays
 * Standard for that month, so only the difference is added.
 */
export function quoteUpgrade(
  today: Day,
  term: ClaudeTerm,
  settings: ClaudeSettings,
  prices: readonly TierPrices[],
): UpgradeQuote | null {
  const schedule = scheduleBooking(today, settings);
  const price = priceOn(prices, schedule.covers.start);
  const following = priceOn(prices, schedule.period.end);
  if (!price || !following) return null;
  const isDifference = !schedule.startsLater || term === "monthly";
  const amountCents = prorate(
    price.premiumCents - (isDifference ? price.standardCents : 0),
    schedule.covers.start,
    schedule.period,
  );
  if (amountCents <= 0) return null;
  return {
    ...schedule,
    amountCents,
    isDifference,
    monthlyCents: following.premiumCents,
  };
}

/**
 * Days from which a new price may apply: billing days whose cancellation
 * deadline has not passed, so members can still react. The very first price may
 * also start today.
 */
export function priceStartOptions(
  today: Day,
  settings: ClaudeSettings,
  hasPrice: boolean,
  count = 3,
): Day[] {
  const options: Day[] = hasPrice ? [] : [today];
  let day = nextBillingDay(today, settings.billingDay);
  while (options.length < count) {
    if (addDays(day, -settings.changeCutoffDays) >= today) options.push(day);
    day = nextBillingDay(day, settings.billingDay);
  }
  return options;
}

const dayMonth = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const dayMonthYear = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export const formatDay = (day: Day) => dayMonth.format(toMs(day));
export const formatDayWithYear = (day: Day) => dayMonthYear.format(toMs(day));

/** "1st", "2nd", "11th", "23rd". */
export function ordinal(day: number) {
  const suffix =
    day >= 11 && day <= 13
      ? "th"
      : (["th", "st", "nd", "rd"][day % 10] ?? "th");
  return `${day}${suffix}`;
}

/** "15 to 31 January 2027", or both months when the period spans two. */
export function formatPeriod(period: Period) {
  const last = lastDayOf(period);
  const sameMonth = period.start.slice(0, 7) === last.slice(0, 7);
  const start = sameMonth
    ? String(Number(period.start.slice(8)))
    : period.start.slice(0, 4) === last.slice(0, 4)
      ? formatDay(period.start)
      : formatDayWithYear(period.start);
  return `${start} to ${formatDayWithYear(last)}`;
}

export function termEndText(term: ClaudeTerm, schedule: Schedule) {
  return term === "once"
    ? `Your plan ends on ${formatDay(lastDayOf(schedule.covers))} by itself. You don’t have to cancel.`
    : "Your plan renews each month until you cancel.";
}
