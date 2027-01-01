"use server";

import { revalidatePath } from "next/cache";
import { returnValidationErrors } from "next-safe-action";
import db from "@/db";
import { actionClient } from "@/lib/action-client";
import { writeAuditLog } from "@/lib/audit-log";
import { newId } from "@/lib/id";
import { can } from "@/lib/permissions/server";
import { getPrices, getSettings } from "../db/queries";
import { claudePrice } from "../db/schema";
import { formatDayWithYear, priceStartOptions } from "../lib/billing";
import { currentDay } from "../lib/clock";
import { formatEuro, parseEuro } from "../lib/money";
import { parseAssumptions, priceFormSchema } from "../lib/prices";

export const savePricesAction = actionClient
  .inputSchema(priceFormSchema)
  .action(async ({ parsedInput, ctx }) => {
    if (!(await can("apps.claude.prices.manage")))
      throw new Error("Not authorized to change Claude prices.");

    const [prices, settings] = await Promise.all([getPrices(), getSettings()]);
    // The page may have been open past a deadline.
    const options = priceStartOptions(
      currentDay(),
      settings,
      prices.length > 0,
    );
    if (!options.includes(parsedInput.effectiveFrom))
      returnValidationErrors(priceFormSchema, {
        effectiveFrom: {
          _errors: ["This date is no longer available. Reload the page."],
        },
      });

    const standardCents = parseEuro(parsedInput.standard);
    const premiumCents = parseEuro(parsedInput.premium);
    const assumptions = parseAssumptions(parsedInput.assumptions);
    if (!standardCents || !premiumCents || !assumptions)
      throw new Error("Claude prices passed validation but did not parse.");

    const { effectiveFrom } = parsedInput;
    await db.transaction(async (tx) => {
      await tx.insert(claudePrice).values({
        id: newId("claudePrice"),
        effectiveFrom,
        standardCents,
        premiumCents,
        assumptions,
        createdBy: ctx.user.id,
      });
      await writeAuditLog(
        {
          category: "claude",
          eventType: "claude.prices_changed",
          actor: { id: ctx.user.id, name: ctx.user.name },
          metadata: { effectiveFrom, standardCents, premiumCents, assumptions },
          description: `Standard ${formatEuro(standardCents)}, Premium ${formatEuro(premiumCents)} from ${formatDayWithYear(effectiveFrom)}`,
        },
        tx,
      );
    });
    revalidatePath("/claude", "layout");
  });
