import Link from "next/link";
import { redirect } from "next/navigation";
import type { SearchParams } from "nuqs/server";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createMetadata } from "@/lib/metadata";
import { can } from "@/lib/permissions/server";
import { MemberFilter } from "../components/member-filter";
import { SeatsHeader } from "../components/seats-header";
import { StatusBadge } from "../components/status-badge";
import { getCurrentPlans, getSettings } from "../db/queries";
import { currentDay } from "../lib/clock";
import { memberFilterCache } from "../lib/member-filter";
import { memberRow } from "../lib/member-row";

export const metadata = createMetadata({
  title: "Members with Claude",
  description: "Everyone who has a Claude plan.",
});

export default async function MembersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  if (!(await can("apps.claude.manage"))) redirect("/claude");
  const [{ show }, plans, settings] = await Promise.all([
    memberFilterCache.parse(searchParams),
    getCurrentPlans(),
    getSettings(),
  ]);
  const today = currentDay();
  const rows = plans
    .map((plan) => ({
      id: plan.id,
      name: plan.memberName,
      ...memberRow(plan, settings.billingDay, today),
    }))
    .filter((row) => show === "all" || row.needsAction);

  return (
    <div className="space-y-6">
      <SeatsHeader current="members" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MemberFilter />
        <p className="text-sm text-muted-foreground">
          {rows.length === 1 ? "1 member" : `${rows.length} members`}
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {show === "all" ? "Nobody has Claude yet." : "Nothing to do."}
        </p>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Member</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead>Access</TableHead>
                <TableHead className="pr-4">Renewal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="py-3 pl-4">
                    <Link
                      href={`/claude/seats/members/${row.id}`}
                      className="font-semibold underline-offset-4 hover:underline"
                    >
                      {row.name}
                    </Link>
                  </TableCell>
                  <TableCell>{row.plan}</TableCell>
                  <TableCell>
                    <StatusBadge tone={row.payment.tone}>
                      {row.payment.text}
                    </StatusBadge>
                  </TableCell>
                  <TableCell>
                    <StatusBadge tone={row.access.tone}>
                      {row.access.text}
                    </StatusBadge>
                  </TableCell>
                  <TableCell className="pr-4">{row.renewal}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
