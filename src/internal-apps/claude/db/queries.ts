import "server-only";

import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { cache } from "react";
import db from "@/db";
import { user } from "@/db/schema/auth";
import { type ClaudeSettings, DEFAULT_SETTINGS } from "../lib/settings";
import {
  claudeCharge,
  claudePlan,
  claudePrice,
  claudeSeatTask,
  claudeSettings,
} from "./schema";

/** Newest change first, which is the order `priceOn` relies on. */
export const getPrices = cache(async () =>
  db
    .select({
      id: claudePrice.id,
      effectiveFrom: claudePrice.effectiveFrom,
      standardCents: claudePrice.standardCents,
      premiumCents: claudePrice.premiumCents,
      assumptions: claudePrice.assumptions,
      createdAt: claudePrice.createdAt,
      createdByName: user.name,
    })
    .from(claudePrice)
    .leftJoin(user, eq(user.id, claudePrice.createdBy))
    .orderBy(desc(claudePrice.createdAt), desc(claudePrice.id)),
);

export const getSettings = cache(async (): Promise<ClaudeSettings> => {
  const [row] = await db
    .select({
      billingDay: claudeSettings.billingDay,
      changeCutoffDays: claudeSettings.changeCutoffDays,
      debitLeadDays: claudeSettings.debitLeadDays,
      failedDebitFeeCents: claudeSettings.failedDebitFeeCents,
      debitsEnabled: claudeSettings.debitsEnabled,
    })
    .from(claudeSettings)
    .limit(1);
  return row ?? DEFAULT_SETTINGS;
});

export async function getUsersEmails(userIds: string[]): Promise<string[]> {
  if (userIds.length === 0) return [];
  const rows = await db
    .select({ email: user.email })
    .from(user)
    .where(and(inArray(user.id, userIds), isNotNull(user.email)));
  return rows.flatMap((row) => (row.email ? [row.email] : []));
}

/** The member's newest plan with its payments, newest first. */
export const getMyPlan = cache(async (userId: string) => {
  const [plan] = await db
    .select()
    .from(claudePlan)
    .where(eq(claudePlan.userId, userId))
    .orderBy(desc(claudePlan.createdAt))
    .limit(1);
  if (!plan) return null;
  const charges = await db
    .select({
      id: claudeCharge.id,
      kind: claudeCharge.kind,
      status: claudeCharge.status,
      amountCents: claudeCharge.amountCents,
      coversFrom: claudeCharge.coversFrom,
      coversUntil: claudeCharge.coversUntil,
      createdAt: claudeCharge.createdAt,
      taskStatus: claudeSeatTask.status,
    })
    .from(claudeCharge)
    .leftJoin(claudeSeatTask, eq(claudeSeatTask.chargeId, claudeCharge.id))
    .where(eq(claudeCharge.planId, plan.id))
    .orderBy(desc(claudeCharge.createdAt));
  return { ...plan, charges };
});

export type MyPlan = NonNullable<Awaited<ReturnType<typeof getMyPlan>>>;

/** Everything an admin needs: payments of first bookings and upgrades. */
export const getSeatOverview = async () => {
  const [charges, seats] = await Promise.all([
    db
      .select({
        id: claudeCharge.id,
        kind: claudeCharge.kind,
        tier: claudeCharge.tier,
        status: claudeCharge.status,
        amountCents: claudeCharge.amountCents,
        coversFrom: claudeCharge.coversFrom,
        coversUntil: claudeCharge.coversUntil,
        paymentId: claudeCharge.gocardlessPaymentId,
        planStatus: claudePlan.status,
        taskId: claudeSeatTask.id,
        taskStatus: claudeSeatTask.status,
        dueOn: claudeSeatTask.dueOn,
        memberName: user.name,
        memberEmail: user.email,
      })
      .from(claudeCharge)
      .innerJoin(claudePlan, eq(claudePlan.id, claudeCharge.planId))
      .innerJoin(user, eq(user.id, claudePlan.userId))
      .leftJoin(claudeSeatTask, eq(claudeSeatTask.chargeId, claudeCharge.id))
      .orderBy(asc(claudeCharge.createdAt)),
    db
      .select({ tier: claudePlan.tier })
      .from(claudePlan)
      .where(eq(claudePlan.status, "active")),
  ]);
  return { charges, seats };
};

export type SeatCharge = Awaited<
  ReturnType<typeof getSeatOverview>
>["charges"][number];
