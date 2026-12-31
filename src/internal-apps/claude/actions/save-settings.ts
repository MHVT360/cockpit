"use server";

import { revalidatePath } from "next/cache";
import db from "@/db";
import { actionClient } from "@/lib/action-client";
import { writeAuditLog } from "@/lib/audit-log";
import { can } from "@/lib/permissions/server";
import { getSettings } from "../db/queries";
import { claudeSettings } from "../db/schema";
import { settingsFormSchema, settingsFromForm } from "../lib/settings";

export const saveSettingsAction = actionClient
  .inputSchema(settingsFormSchema)
  .action(async ({ parsedInput, ctx }) => {
    if (!(await can("apps.claude.prices.manage")))
      throw new Error("Not authorized to change Claude settings.");

    const before = await getSettings();
    const after = settingsFromForm(parsedInput);
    await db.transaction(async (tx) => {
      await tx
        .insert(claudeSettings)
        .values(after)
        .onConflictDoUpdate({
          target: claudeSettings.id,
          set: { ...after, updatedAt: new Date() },
        });
      await writeAuditLog(
        {
          category: "claude",
          eventType: "claude.settings_changed",
          actor: { id: ctx.user.id, name: ctx.user.name },
          metadata: { before, after },
          description: "Claude settings changed",
        },
        tx,
      );
    });
    revalidatePath("/claude", "layout");
  });
