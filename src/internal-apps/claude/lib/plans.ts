export const claudeTiers = ["standard", "premium"] as const;
export type ClaudeTier = (typeof claudeTiers)[number];

export const claudeTerms = ["monthly", "once"] as const;
/** `monthly` renews until cancelled, `once` ends by itself after one period. */
export type ClaudeTerm = (typeof claudeTerms)[number];

export const TIER_INFO: Record<
  ClaudeTier,
  { name: string; summary: string; features: string[] }
> = {
  standard: {
    name: "Standard",
    summary: "For everyday work, studying and projects",
    features: [
      "Claude on web, desktop and phone",
      "Claude Code included",
      "More usage per session than Claude Pro",
    ],
  },
  premium: {
    name: "Premium",
    summary: "For heavy use, like coding most of the day",
    features: [
      "Everything in Standard",
      "Higher usage limits",
      "Best if you often reach the Standard limit",
    ],
  },
};
