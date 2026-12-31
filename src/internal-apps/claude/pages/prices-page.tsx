import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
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
import { PageTitle } from "../components/page-title";
import { PriceForm } from "../components/price-form";
import { getPrices, getSettings } from "../db/queries";
import {
  berlinToday,
  formatDayWithYear,
  priceOn,
  priceStartOptions,
} from "../lib/billing";
import { DEFAULT_ASSUMPTIONS } from "../lib/costs";
import { decimalInput, formatEuro } from "../lib/money";
import { assumptionInputs } from "../lib/prices";

export const metadata = createMetadata({
  title: "Claude prices",
  description: "Set what members pay for Claude.",
});

export default async function PricesPage() {
  if (!(await can("apps.claude.manage"))) redirect("/claude");
  const [canEdit, prices, settings] = await Promise.all([
    can("apps.claude.prices.manage"),
    getPrices(),
    getSettings(),
  ]);
  const today = berlinToday();
  const current = priceOn(prices, today);
  const latest = prices[0];
  // Prices come newest change first, so a repeated date was replaced.
  const seen = new Set<string>();
  const history = prices.map((price) => {
    const replaced = seen.has(price.effectiveFrom);
    seen.add(price.effectiveFrom);
    return { ...price, replaced };
  });

  return (
    <div className="space-y-8">
      <PageTitle
        title="Prices"
        description="What members pay per month, and what a seat costs START."
      />
      <PriceForm
        // Start again from the saved values after each change.
        key={latest?.id ?? "first"}
        canEdit={canEdit}
        startOptions={priceStartOptions(today, settings, prices.length > 0).map(
          (day) => ({ value: day, label: formatDayWithYear(day) }),
        )}
        defaults={{
          standard: decimalInput((latest?.standardCents ?? 1100) / 100, 2),
          premium: decimalInput((latest?.premiumCents ?? 5400) / 100, 2),
          assumptions: assumptionInputs(
            latest?.assumptions ?? DEFAULT_ASSUMPTIONS,
          ),
        }}
      />
      <section className="space-y-3.5">
        <h2 className="font-bold">Price history</h2>
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No prices saved yet. Members see “Price not set yet”.
          </p>
        ) : (
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Applies from</TableHead>
                  <TableHead className="text-right">Standard</TableHead>
                  <TableHead className="text-right">Premium</TableHead>
                  <TableHead>Changed by</TableHead>
                  <TableHead className="pr-4">
                    <span className="sr-only">State</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((price) => (
                  <TableRow key={price.id}>
                    <TableCell className="py-3 pl-4 font-medium">
                      {formatDayWithYear(price.effectiveFrom)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatEuro(price.standardCents)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatEuro(price.premiumCents)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {price.createdByName ?? "Former member"},{" "}
                      {formatDayWithYear(berlinToday(price.createdAt))}
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      {price.replaced ? (
                        <Badge variant="outline">Replaced</Badge>
                      ) : price.id === current?.id ? (
                        <Badge>Current</Badge>
                      ) : price.effectiveFrom > today ? (
                        <Badge variant="secondary">Planned</Badge>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </section>
    </div>
  );
}
