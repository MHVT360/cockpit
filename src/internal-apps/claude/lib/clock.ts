import "server-only";

import { env } from "@/env";
import { addDays, berlinToday, type Day, daysBetween } from "./billing";

/**
 * The calendar the app runs on. Only with simulated payments it can be moved
 * forward, so a whole month can be tried out in minutes. Kept in memory: a
 * restart goes back to the real day.
 */
const store = globalThis as typeof globalThis & { claudeDaysAhead?: number };

const daysAhead = () =>
  env.SIMULATE_CLAUDE_PAYMENTS ? (store.claudeDaysAhead ?? 0) : 0;

export const currentDay = (): Day => addDays(berlinToday(), daysAhead());

export const currentTime = () =>
  new Date(Date.now() + daysAhead() * 86_400_000);

export function moveToDay(day: Day) {
  if (!env.SIMULATE_CLAUDE_PAYMENTS)
    throw new Error("The day can only be changed in a local test.");
  store.claudeDaysAhead = Math.max(0, daysBetween(berlinToday(), day));
}
