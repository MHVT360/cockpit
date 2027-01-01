"use server";

import { revalidatePath } from "next/cache";
import { returnValidationErrors } from "next-safe-action";
import { z } from "zod";
import db from "@/db";
import { actionClient } from "@/lib/action-client";
import { writeAuditLog } from "@/lib/audit-log";
import { can } from "@/lib/permissions/server";
import { claudeStore } from "../db/live-store";
import { claudeInvoice } from "../db/schema";
import { requestClaudeEmails } from "../inngest/request-emails";
import { formatDayWithYear } from "../lib/billing";
import { invoiceSchema } from "../lib/invoices";
import { formatEuro, parseEuro } from "../lib/money";

async function assertAdmin() {
  if (!(await can("apps.claude.manage")))
    throw new Error("Not authorized to manage Claude plans.");
}

/** The admin set the seat count for the next month in Claude. */
export const saveSeatReviewAction = actionClient
  .inputSchema(
    z.object({
      renewsOn: z.iso.date(),
      standardSeats: z.number().int().min(0),
      premiumSeats: z.number().int().min(0),
    }),
  )
  .action(async ({ parsedInput, ctx }) => {
    await assertAdmin();
    await claudeStore().saveReview({ ...parsedInput, doneBy: ctx.user.id });
    await writeAuditLog({
      category: "claude",
      eventType: "claude.seat_count_set",
      actor: { id: ctx.user.id, name: ctx.user.name },
      metadata: parsedInput,
      description: `${parsedInput.standardSeats} Standard and ${parsedInput.premiumSeats} Premium seats from ${formatDayWithYear(parsedInput.renewsOn)}`,
    });
    revalidatePath("/claude", "layout");
  });

export const sendRefundAction = actionClient
  .inputSchema(
    z.union([
      z.object({ refundId: z.string() }),
      z.object({ chargeId: z.string() }),
    ]),
  )
  .action(async ({ parsedInput, ctx }): Promise<{ error?: string }> => {
    await assertAdmin();
    const store = claudeStore();
    const refundId =
      "refundId" in parsedInput
        ? parsedInput.refundId
        : await store.addRefund(parsedInput.chargeId);
    const result = refundId
      ? await store.sendRefund(refundId, ctx.user.id)
      : "not_open";
    revalidatePath("/claude", "layout");
    if (result === "rejected")
      return {
        error:
          "GoCardless did not accept the refund. It works only from 7 days after the debit, and refunds must be switched on in START’s GoCardless account.",
      };
    if (result === "unknown")
      return {
        error: "GoCardless did not answer. Please try again in a few minutes.",
      };
    if (result === "not_open")
      return { error: "This payment cannot be paid back any more." };
    await writeAuditLog({
      category: "claude",
      eventType: "claude.refunded",
      actor: { id: ctx.user.id, name: ctx.user.name },
      metadata: { refundId },
      description: "Claude payment paid back",
    });
    await requestClaudeEmails();
    return {};
  });

export const endPlanAction = actionClient
  .inputSchema(z.object({ planId: z.string() }))
  .action(async ({ parsedInput, ctx }): Promise<{ error?: string }> => {
    await assertAdmin();
    const ended = await claudeStore().endPlan(parsedInput.planId);
    revalidatePath("/claude", "layout");
    if (!ended) return { error: "This plan has already ended." };
    await writeAuditLog({
      category: "claude",
      eventType: "claude.ended_by_admin",
      actor: { id: ctx.user.id, name: ctx.user.name },
      metadata: parsedInput,
      description: "Claude plan ended by an admin",
    });
    await requestClaudeEmails();
    return {};
  });

export const saveInvoiceAction = actionClient
  .inputSchema(invoiceSchema)
  .action(async ({ parsedInput, ctx }) => {
    await assertAdmin();
    const amountCents = parseEuro(parsedInput.amount);
    if (!amountCents)
      returnValidationErrors(invoiceSchema, {
        amount: { _errors: ["Enter an amount, like 210,50."] },
      });
    const row = {
      renewsOn: parsedInput.renewsOn,
      amountCents,
      savedBy: ctx.user.id,
    };
    await db.transaction(async (tx) => {
      await tx
        .insert(claudeInvoice)
        .values(row)
        .onConflictDoUpdate({
          target: claudeInvoice.renewsOn,
          set: { ...row, updatedAt: new Date() },
        });
      await writeAuditLog(
        {
          category: "claude",
          eventType: "claude.invoice_saved",
          actor: { id: ctx.user.id, name: ctx.user.name },
          metadata: { renewsOn: row.renewsOn, amountCents },
          description: `Claude invoice ${formatEuro(amountCents)}, from ${formatDayWithYear(row.renewsOn)}`,
        },
        tx,
      );
    });
    revalidatePath("/claude", "layout");
  });
