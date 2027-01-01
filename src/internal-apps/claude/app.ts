import type {
  InternalAppDefinition,
  InternalAppNavItem,
} from "@/lib/apps/types";

export const claudeApp = {
  kind: "internal",
  id: "claude",
  name: "Claude",
  category: "internal",
  analyticsId: "claude",
  basePath: "/claude",
  // Members see it only once the switch in the settings of the app is on, see
  // `isClosedPreview` in `src/lib/apps/server.ts`.
  visibility: { kind: "status", statuses: ["member", "supporting_alumni"] },
  description: "Book Claude at the nonprofit price.",
  nav: {
    items: [{ label: "Claude plan", href: "/claude", icon: "plan" }],
  },
} as const satisfies InternalAppDefinition;

/** For the people who run the Claude plans. */
export const adminNavItems = [
  { label: "Claude seats", href: "/claude/seats", icon: "seats" },
  { label: "Prices", href: "/claude/prices", icon: "tag" },
  { label: "Settings", href: "/claude/settings", icon: "settings" },
] as const satisfies readonly InternalAppNavItem[];
