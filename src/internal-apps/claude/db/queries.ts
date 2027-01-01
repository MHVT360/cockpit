import "server-only";

import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
} from "drizzle-orm";
import { cache } from "react";
import db from "@/db";
import { user } from "@/db/schema/auth";
import type { Day } from "../lib/billing";
import { type ClaudeSettings, DEFAULT_SETTINGS } from "../lib/settings";
import {
  claudeCharge,
  claudeInvoice,
  claudePlan,
  claudePrice,
  claudeRefund,
  claudeSeatReview,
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
      noticeDays: claudeSettings.noticeDays,
      reviewDays: claudeSettings.reviewDays,
      keepAfterLeaving: claudeSettings.keepAfterLeaving,
      debitsEnabled: claudeSettings.debitsEnabled,
      openToMembers: claudeSettings.openToMembers,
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

const planCharges = (planIds: string[]) =>
  db
    .select({
      id: claudeCharge.id,
      planId: claudeCharge.planId,
      kind: claudeCharge.kind,
      tier: claudeCharge.tier,
      status: claudeCharge.status,
      amountCents: claudeCharge.amountCents,
      feeCents: claudeCharge.feeCents,
      coversFrom: claudeCharge.coversFrom,
      coversUntil: claudeCharge.coversUntil,
      isDifference: claudeCharge.isDifference,
      provided: claudeCharge.provided,
      paymentId: claudeCharge.gocardlessPaymentId,
      createdAt: claudeCharge.createdAt,
      refundStatus: claudeRefund.status,
    })
    .from(claudeCharge)
    .leftJoin(claudeRefund, eq(claudeRefund.chargeId, claudeCharge.id))
    .where(inArray(claudeCharge.planId, planIds))
    .orderBy(desc(claudeCharge.createdAt), desc(claudeCharge.coversFrom));

const planTasks = (planIds: string[]) =>
  db
    .select({
      id: claudeSeatTask.id,
      planId: claudeSeatTask.planId,
      chargeId: claudeSeatTask.chargeId,
      kind: claudeSeatTask.kind,
      status: claudeSeatTask.status,
      dueOn: claudeSeatTask.dueOn,
      doneAt: claudeSeatTask.doneAt,
    })
    .from(claudeSeatTask)
    .where(inArray(claudeSeatTask.planId, planIds))
    .orderBy(asc(claudeSeatTask.dueOn), asc(claudeSeatTask.createdAt));

/** Adds payments, newest first, and seat changes to plans. */
async function withDetails<T extends typeof claudePlan.$inferSelect>(
  plans: T[],
) {
  if (plans.length === 0) return [];
  const ids = plans.map((plan) => plan.id);
  const [charges, tasks] = await Promise.all([
    planCharges(ids),
    planTasks(ids),
  ]);
  return plans.map((plan) => ({
    ...plan,
    charges: charges
      .filter((charge) => charge.planId === plan.id)
      .map((charge) => ({
        ...charge,
        hasRefund: charge.refundStatus !== null,
      })),
    tasks: tasks.filter((task) => task.planId === plan.id),
  }));
}

/** The member's newest plan. */
export const getMyPlan = cache(async (userId: string) => {
  const plans = await db
    .select()
    .from(claudePlan)
    .where(eq(claudePlan.userId, userId))
    .orderBy(desc(claudePlan.createdAt))
    .limit(1);
  return (await withDetails(plans))[0] ?? null;
});

export type MyPlan = NonNullable<Awaited<ReturnType<typeof getMyPlan>>>;

const memberPlans = () =>
  db
    .select({
      plan: claudePlan,
      memberName: user.name,
      memberEmail: user.email,
    })
    .from(claudePlan)
    .innerJoin(user, eq(user.id, claudePlan.userId))
    .$dynamic();

const flat = (rows: Awaited<ReturnType<typeof memberPlans>>) =>
  withDetails(
    rows.map(({ plan, memberName, memberEmail }) => ({
      ...plan,
      memberName,
      memberEmail,
    })),
  );

/** All plans that run or still hold a seat in Claude, by member name. */
export const getCurrentPlans = cache(async () =>
  flat(
    await memberPlans()
      .where(or(ne(claudePlan.status, "ended"), isNotNull(claudePlan.seat)))
      .orderBy(asc(user.name)),
  ),
);

export async function getPlan(planId: string) {
  const rows = await memberPlans().where(eq(claudePlan.id, planId));
  return (await flat(rows))[0] ?? null;
}

export type MemberPlan = Awaited<ReturnType<typeof getCurrentPlans>>[number];

/** Changes marked as done since `since`, newest first. */
export const getDoneTasks = (since: Date) =>
  db
    .select({
      id: claudeSeatTask.id,
      planId: claudeSeatTask.planId,
      kind: claudeSeatTask.kind,
      doneAt: claudeSeatTask.doneAt,
      memberName: user.name,
    })
    .from(claudeSeatTask)
    .innerJoin(claudePlan, eq(claudePlan.id, claudeSeatTask.planId))
    .innerJoin(user, eq(user.id, claudePlan.userId))
    .where(
      and(eq(claudeSeatTask.status, "done"), gte(claudeSeatTask.doneAt, since)),
    )
    .orderBy(desc(claudeSeatTask.doneAt));

/** Refunds an admin still has to send. */
export const getOpenRefunds = () =>
  db
    .select({
      id: claudeRefund.id,
      planId: claudeCharge.planId,
      status: claudeRefund.status,
      reason: claudeRefund.reason,
      amountCents: claudeRefund.amountCents,
      coversFrom: claudeCharge.coversFrom,
      coversUntil: claudeCharge.coversUntil,
      memberName: user.name,
    })
    .from(claudeRefund)
    .innerJoin(claudeCharge, eq(claudeCharge.id, claudeRefund.chargeId))
    .innerJoin(claudePlan, eq(claudePlan.id, claudeCharge.planId))
    .innerJoin(user, eq(user.id, claudePlan.userId))
    .where(ne(claudeRefund.status, "sent"))
    .orderBy(asc(claudeRefund.createdAt));

export const getSeatReview = async (renewsOn: Day) =>
  (
    await db
      .select()
      .from(claudeSeatReview)
      .where(eq(claudeSeatReview.renewsOn, renewsOn))
  )[0] ?? null;

/**
 * Claude invoices next to what members paid for the same month. Payments that
 * came back do not count.
 */
export async function getInvoices() {
  const [invoices, income] = await Promise.all([
    db.select().from(claudeInvoice).orderBy(desc(claudeInvoice.renewsOn)),
    db
      .select({
        coversUntil: claudeCharge.coversUntil,
        amountCents: claudeCharge.amountCents,
      })
      .from(claudeCharge)
      .leftJoin(claudeRefund, eq(claudeRefund.chargeId, claudeCharge.id))
      .where(
        and(
          inArray(claudeCharge.status, ["confirmed", "paid_out"]),
          isNull(claudeRefund.id),
        ),
      ),
  ]);
  return { invoices, income };
}
