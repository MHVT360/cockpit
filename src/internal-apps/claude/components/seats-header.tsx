import Link from "next/link";
import { cn } from "@/lib/utils";
import { PageTitle } from "./page-title";

const TABS = [
  { id: "todo", label: "To do", href: "/claude/seats" },
  { id: "members", label: "Members", href: "/claude/seats/members" },
] as const;

export function SeatsHeader({
  current,
}: {
  current: (typeof TABS)[number]["id"];
}) {
  return (
    <div className="space-y-4">
      <PageTitle
        title="Claude seats"
        description="Make each change in Claude, then mark it as done here. The member gets an email."
      />
      <nav aria-label="Claude seats" className="flex gap-6 border-b">
        {TABS.map((tab) => (
          <Link
            key={tab.id}
            href={tab.href}
            aria-current={tab.id === current ? "page" : undefined}
            className={cn(
              "-mb-px flex min-h-11 items-center border-b-2 text-sm font-semibold",
              tab.id === current
                ? "border-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
