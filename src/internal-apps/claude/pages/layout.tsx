import { redirect } from "next/navigation";
import { AppShell } from "@/components/apps/app-shell";
import { getCurrentUser } from "@/db/user";
import { requireAppAccess } from "@/lib/apps/server";
import { can } from "@/lib/permissions/server";
import { adminNavItems, claudeApp } from "../app";

export default async function ClaudeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireAppAccess("claude");
  const [user, isAdmin] = await Promise.all([
    getCurrentUser(),
    can("apps.claude.manage"),
  ]);
  if (!user) redirect("/auth");
  return (
    <AppShell
      appId="claude"
      navItems={[...claudeApp.nav.items, ...(isAdmin ? adminNavItems : [])]}
      user={{
        name: user.name,
        email: user.email,
        image: user.image,
        firstName: user.firstName,
        lastName: user.lastName,
      }}
    >
      {children}
    </AppShell>
  );
}
