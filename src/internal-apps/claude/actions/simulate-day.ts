"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionClient } from "@/lib/action-client";
import { can } from "@/lib/permissions/server";
import { runDailyCheck } from "../inngest/daily";
import { requestClaudeEmails } from "../inngest/request-emails";
import { addDays } from "../lib/billing";
import { currentDay, moveToDay } from "../lib/clock";
import { paymentMode } from "../lib/gocardless-gateway";

/** Local test only: moves the calendar on and runs each morning's check. */
export const simulateDaysAction = actionClient
  .inputSchema(z.object({ days: z.number().int().min(1).max(31) }))
  .action(async ({ parsedInput }) => {
    if (paymentMode() !== "simulated" || !(await can("apps.claude.manage")))
      throw new Error("Days can only be simulated locally.");
    for (let day = 0; day < parsedInput.days; day++) {
      moveToDay(addDays(currentDay(), 1));
      await runDailyCheck((_id, work) => work());
    }
    await requestClaudeEmails();
    revalidatePath("/claude", "layout");
  });
