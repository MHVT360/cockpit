"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { recordAndProcessGoCardlessEvent } from "@/db/gocardless-events";
import { actionClient } from "@/lib/action-client";
import { nanoid } from "@/lib/id";
import { can } from "@/lib/permissions/server";
import { paymentMode } from "../lib/gocardless-gateway";

/** Local test only: plays the report GoCardless would send. */
export const simulatePaymentAction = actionClient
  .inputSchema(
    z.object({
      paymentId: z.string().startsWith("SIM_"),
      action: z.enum(["confirmed", "failed"]),
    }),
  )
  .action(async ({ parsedInput }) => {
    if (paymentMode() !== "simulated" || !(await can("apps.claude.manage")))
      throw new Error("Payments can only be simulated locally.");
    await recordAndProcessGoCardlessEvent({
      id: `SIM_${nanoid(16)}`,
      resource_type: "payments",
      action: parsedInput.action,
      links: { payment: parsedInput.paymentId },
    });
    revalidatePath("/claude", "layout");
  });
