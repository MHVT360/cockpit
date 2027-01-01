import type { InternalAppDefinition } from "@/lib/apps/types";

export const claudeApp = {
  kind: "internal",
  id: "claude",
  name: "Claude",
  category: "internal",
  analyticsId: "claude",
  basePath: "/claude",
  // Closed preview: only people who run the Claude plans see the app until it
  // is opened to members.
  visibility: { kind: "permission", action: "apps.claude.manage" },
  description: "Book Claude at the nonprofit price.",
  nav: {
    items: [
      { label: "Claude plan", href: "/claude", icon: "plan" },
      { label: "Claude seats", href: "/claude/seats", icon: "seats" },
      { label: "Prices", href: "/claude/prices", icon: "tag" },
      { label: "Settings", href: "/claude/settings", icon: "settings" },
    ],
  },
} as const satisfies InternalAppDefinition;
