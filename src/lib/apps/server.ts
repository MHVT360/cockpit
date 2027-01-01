import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";
import { getUserAuthority } from "@/db/authority";
import { getCurrentUser } from "@/db/user";
import { getSettings as getClaudeSettings } from "@/internal-apps/claude/db/queries";
import { evaluateAuth, type UserAuthority } from "@/lib/permissions";
import {
  type AppSection,
  getApp,
  visibleAppSections,
  visibleApps,
} from "./registry";
import type { AppDefinition } from "./types";
import { evaluateAppVisibility } from "./visibility";

/**
 * Server-side access checks for apps.
 *
 * The registry is advisory: it decides what to *render*. Routes must assert
 * independently, because a hidden card is not a security boundary. Enforcement
 * has three layers:
 *
 *   1. `(apps)/<slug>/layout.tsx` calls `requireAppAccess()` — gates page renders.
 *   2. Every server action in the app calls `can()` itself — layouts do NOT
 *      protect server actions, which are independently addressable POST endpoints.
 *   3. Client `useCan()` and the launcher listing — affordances only.
 */

/**
 * Both `getCurrentUser` and `getUserAuthority` are already React-cached, so this
 * costs no extra query when the layout has already resolved authority.
 */
export const getCurrentAuthority = cache(
  async (): Promise<UserAuthority | null> => {
    const user = await getCurrentUser();
    if (!user) return null;
    return getUserAuthority(user.id);
  },
);

/**
 * Apps that can be tried out by the people who run them before everyone sees
 * them. The switch is in the settings of the app, and the registry holds no
 * database calls, so the check lives here.
 */
async function isClosedPreview(
  id: string,
  authority: UserAuthority | null,
): Promise<boolean> {
  if (id !== "claude" || !authority) return false;
  if (evaluateAuth(authority, "apps.claude.manage")) return false;
  return !(await getClaudeSettings()).openToMembers;
}

async function closedPreviewIds(
  authority: UserAuthority | null,
): Promise<string[]> {
  return (await isClosedPreview("claude", authority)) ? ["claude"] : [];
}

export async function getVisibleApps(): Promise<AppDefinition[]> {
  const authority = await getCurrentAuthority();
  const closed = await closedPreviewIds(authority);
  return visibleApps(authority).filter((app) => !closed.includes(app.id));
}

export async function getVisibleAppSections(): Promise<AppSection[]> {
  const authority = await getCurrentAuthority();
  const closed = await closedPreviewIds(authority);
  return visibleAppSections(authority)
    .map((section) => ({
      ...section,
      apps: section.apps.filter((app) => !closed.includes(app.id)),
    }))
    .filter((section) => section.apps.length > 0);
}

export async function canAccessApp(id: string): Promise<boolean> {
  const app = getApp(id);
  if (!app) return false;
  const authority = await getCurrentAuthority();
  return (
    evaluateAppVisibility(authority, app.visibility) &&
    !(await isClosedPreview(id, authority))
  );
}

/**
 * Assert access to an app, or bounce to the launcher. Call this in the app's
 * `layout.tsx` so it covers every nested route, including ones added later.
 */
export async function requireAppAccess(id: string): Promise<void> {
  if (!(await canAccessApp(id))) {
    redirect("/tools");
  }
}
