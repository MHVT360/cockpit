"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import db from "@/db";
import { user } from "@/db/schema/auth";
import { actionClient } from "@/lib/action-client";
import { writeAuditLog } from "@/lib/audit-log";
import { can } from "@/lib/permissions/server";
import { claudeStore } from "../db/live-store";
import { requestClaudeEmails } from "../inngest/request-emails";
import { TIER_INFO } from "../lib/plans";

export const completeSeatTaskAction = actionClient
  .inputSchema(z.object({ taskId: z.string() }))
  .action(async ({ parsedInput, ctx }): Promise<{ error?: string }> => {
    if (!(await can("apps.claude.manage")))
      throw new Error("Not authorized to change Claude seats.");
    const done = await claudeStore().completeTask(
      parsedInput.taskId,
      ctx.user.id,
    );
    revalidatePath("/claude", "layout");
    if (!done)
      return {
        error: "This change is not open any more. Check the list again.",
      };
    const member = await db.query.user.findFirst({
      where: eq(user.id, done.userId),
      columns: { id: true, name: true },
    });
    await writeAuditLog({
      category: "claude",
      eventType: "claude.seat_changed",
      actor: { id: ctx.user.id, name: ctx.user.name },
      subject: member ?? null,
      metadata: { taskId: parsedInput.taskId, ...done },
      description: `Claude ${TIER_INFO[done.tier].name} set up`,
    });
    await requestClaudeEmails();
    return {};
  });
