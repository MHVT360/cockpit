import { and, asc, eq, inArray, isNull, lte, ne } from "drizzle-orm";
import type db from "@/db";
import { user } from "@/db/schema/auth";
import { newId } from "@/lib/id";
import {
  berlinToday,
  type Day,
  formatPeriod,
  type Period,
} from "../lib/billing";
import {
  type ChargeKind,
  type EmailKind,
  nextChargeStatus,
  settlePlan,
} from "../lib/charges";
import { isRejected, type PaymentGateway } from "../lib/gateway";
import { type ClaudeTerm, type ClaudeTier, TIER_INFO } from "../lib/plans";
import {
  claudeCharge,
  claudeEmail,
  claudePlan,
  claudeSeatTask,
} from "./schema";

type Database = Pick<typeof db, "select" | "insert" | "update" | "transaction">;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

type NewCharge = {
  kind: ChargeKind;
  tier: ClaudeTier;
  amountCents: number;
  covers: Period;
  isDifference?: boolean;
  mandateId: string;
};

/**
 * Every change to plans and payments goes through here. Each one locks the plan
 * first, so a click, a GoCardless report and the daily check cannot overlap.
 */
export function createClaudeStore(
  database: Database,
  gateway: PaymentGateway,
  today: () => Day = berlinToday,
) {
  const lockPlan = async (tx: Tx, planId: string) => {
    const [plan] = await tx
      .select()
      .from(claudePlan)
      .where(eq(claudePlan.id, planId))
      .for("update");
    return plan;
  };

  const queueEmails = async (
    tx: Tx,
    emails: { chargeId: string; kind: EmailKind; sendOn: Day }[],
  ) => {
    if (emails.length === 0) return;
    await tx
      .insert(claudeEmail)
      .values(emails.map((email) => ({ id: newId("claudeEmail"), ...email })))
      .onConflictDoNothing();
  };

  const insertCharge = async (tx: Tx, planId: string, charge: NewCharge) => {
    const [row] = await tx
      .insert(claudeCharge)
      .values({
        id: newId("claudeCharge"),
        planId,
        kind: charge.kind,
        tier: charge.tier,
        amountCents: charge.amountCents,
        coversFrom: charge.covers.start,
        coversUntil: charge.covers.end,
        isDifference: charge.isDifference ?? false,
        mandateId: charge.mandateId,
        consentedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning({ id: claudeCharge.id });
    return row?.id ?? null;
  };

  const settle = async (tx: Tx, planId: string) => {
    const plan = await lockPlan(tx, planId);
    if (!plan) return;
    const charges = await tx
      .select()
      .from(claudeCharge)
      .where(eq(claudeCharge.planId, planId));
    const tasks = await tx
      .select({
        id: claudeSeatTask.id,
        chargeId: claudeSeatTask.chargeId,
        status: claudeSeatTask.status,
      })
      .from(claudeSeatTask)
      .innerJoin(claudeCharge, eq(claudeCharge.id, claudeSeatTask.chargeId))
      .where(eq(claudeCharge.planId, planId));
    const changes = settlePlan(
      { status: plan.status, charges, tasks },
      today(),
    );
    if (changes.status !== plan.status)
      await tx
        .update(claudePlan)
        .set({
          status: changes.status,
          endReason: changes.endReason,
          endedAt: changes.status === "ended" ? new Date() : null,
        })
        .where(eq(claudePlan.id, planId));
    if (changes.newTasks.length > 0)
      await tx
        .insert(claudeSeatTask)
        .values(
          changes.newTasks.map((task) => ({
            id: newId("claudeSeatTask"),
            ...task,
          })),
        )
        .onConflictDoNothing();
    if (changes.cancelTaskIds.length > 0)
      await tx
        .update(claudeSeatTask)
        .set({ status: "cancelled" })
        .where(inArray(claudeSeatTask.id, changes.cancelTaskIds));
    await queueEmails(tx, changes.emails);
  };

  /** Applies a status GoCardless reported. False if it changed nothing. */
  const applyStatus = (chargeId: string, reported: string) =>
    database.transaction(async (tx) => {
      const [found] = await tx
        .select({ planId: claudeCharge.planId })
        .from(claudeCharge)
        .where(eq(claudeCharge.id, chargeId));
      if (!found) return false;
      await lockPlan(tx, found.planId);
      const [charge] = await tx
        .select({ status: claudeCharge.status })
        .from(claudeCharge)
        .where(eq(claudeCharge.id, chargeId));
      const next = nextChargeStatus(charge.status, reported);
      if (!next) return false;
      await tx
        .update(claudeCharge)
        .set({ status: next })
        .where(eq(claudeCharge.id, chargeId));
      await settle(tx, found.planId);
      return true;
    });

  /**
   * Hands a saved charge to GoCardless. `unknown` means it did not answer: the
   * charge stays open and the daily check sends it again with the same key.
   */
  const submit = async (
    chargeId: string,
  ): Promise<"submitted" | "rejected" | "unknown"> => {
    const [charge] = await database
      .select()
      .from(claudeCharge)
      .where(eq(claudeCharge.id, chargeId));
    let paymentId: string;
    try {
      const payment = await gateway.create({
        mandateId: charge.mandateId,
        amountCents: charge.amountCents,
        description: `Claude ${TIER_INFO[charge.tier].name}${charge.isDifference ? " upgrade" : ""}, ${formatPeriod({ start: charge.coversFrom, end: charge.coversUntil })}`,
        idempotencyKey: charge.id,
      });
      paymentId = payment.id;
    } catch (error) {
      console.error(`[claude] debit ${chargeId} was not created`, error);
      if (!isRejected(error)) return "unknown";
      await applyStatus(chargeId, "failed");
      return "rejected";
    }
    await database.transaction(async (tx) => {
      await tx
        .update(claudeCharge)
        .set({ gocardlessPaymentId: paymentId })
        .where(eq(claudeCharge.id, chargeId));
      await queueEmails(tx, [{ chargeId, kind: "booked", sendOn: today() }]);
    });
    return "submitted";
  };

  return {
    submit,
    applyStatus,

    /** Null if the member already has a plan. */
    book: (booking: {
      userId: string;
      term: ClaudeTerm;
      charge: Omit<NewCharge, "kind">;
    }): Promise<string | null> =>
      database.transaction(async (tx) => {
        const [plan] = await tx
          .insert(claudePlan)
          .values({
            id: newId("claudePlan"),
            userId: booking.userId,
            tier: booking.charge.tier,
            term: booking.term,
          })
          .onConflictDoNothing()
          .returning({ id: claudePlan.id });
        return plan
          ? insertCharge(tx, plan.id, { ...booking.charge, kind: "initial" })
          : null;
      }),

    /** Null if the plan cannot be upgraded, or already is. */
    upgrade: (
      userId: string,
      charge: Omit<NewCharge, "kind" | "tier">,
    ): Promise<string | null> =>
      database.transaction(async (tx) => {
        const [found] = await tx
          .select({ id: claudePlan.id })
          .from(claudePlan)
          .where(
            and(eq(claudePlan.userId, userId), ne(claudePlan.status, "ended")),
          );
        const plan = found && (await lockPlan(tx, found.id));
        if (plan?.status !== "active" || plan.tier !== "standard") return null;
        const upgrades = await tx
          .select({ id: claudeCharge.id })
          .from(claudeCharge)
          .where(
            and(
              eq(claudeCharge.planId, plan.id),
              eq(claudeCharge.kind, "upgrade"),
              inArray(claudeCharge.status, [
                "created",
                "submitted",
                "confirmed",
                "paid_out",
              ]),
            ),
          );
        if (upgrades.length > 0) return null;
        return insertCharge(tx, plan.id, {
          ...charge,
          kind: "upgrade",
          tier: "premium",
        });
      }),

    /** False if the payment does not belong to the Claude app. */
    async applyPaymentReport(paymentId: string, reported: string) {
      const [charge] = await database
        .select({ id: claudeCharge.id })
        .from(claudeCharge)
        .where(eq(claudeCharge.gocardlessPaymentId, paymentId));
      if (!charge) return false;
      await applyStatus(charge.id, reported);
      return true;
    },

    /** An admin made the change in Claude. False if it is not open any more. */
    completeTask: (taskId: string, adminId: string) =>
      database.transaction(async (tx) => {
        const [found] = await tx
          .select({ planId: claudeCharge.planId })
          .from(claudeSeatTask)
          .innerJoin(claudeCharge, eq(claudeCharge.id, claudeSeatTask.chargeId))
          .where(eq(claudeSeatTask.id, taskId));
        if (!found) return null;
        const plan = await lockPlan(tx, found.planId);
        const [task] = await tx
          .update(claudeSeatTask)
          .set({ status: "done", doneAt: new Date(), doneBy: adminId })
          .where(
            and(
              eq(claudeSeatTask.id, taskId),
              eq(claudeSeatTask.status, "open"),
              lte(claudeSeatTask.dueOn, today()),
            ),
          )
          .returning();
        if (!task) return null;
        const [charge] = await tx
          .select({ tier: claudeCharge.tier })
          .from(claudeCharge)
          .where(eq(claudeCharge.id, task.chargeId));
        await tx
          .update(claudePlan)
          .set({
            tier: charge.tier,
            status: "active",
            activatedAt: plan.activatedAt ?? new Date(),
          })
          .where(eq(claudePlan.id, plan.id));
        await queueEmails(tx, [
          { chargeId: task.chargeId, kind: "access_ready", sendOn: today() },
        ]);
        return { userId: plan.userId, tier: charge.tier, kind: task.kind };
      }),

    /** Charges the daily check asks GoCardless about. */
    openCharges: () =>
      database
        .select({
          id: claudeCharge.id,
          gocardlessPaymentId: claudeCharge.gocardlessPaymentId,
        })
        .from(claudeCharge)
        .where(
          inArray(claudeCharge.status, ["created", "submitted", "confirmed"]),
        )
        .orderBy(asc(claudeCharge.createdAt)),

    /** Catches up on a charge whose report or answer got lost. */
    async syncCharge(charge: {
      id: string;
      gocardlessPaymentId: string | null;
    }) {
      if (!charge.gocardlessPaymentId) return submit(charge.id);
      const status = await gateway.status(charge.gocardlessPaymentId);
      if (!status) return "unchanged";
      return (await applyStatus(charge.id, status)) ? status : "unchanged";
    },

    dueEmails: () =>
      database
        .select({
          id: claudeEmail.id,
          kind: claudeEmail.kind,
          chargeKind: claudeCharge.kind,
          chargeStatus: claudeCharge.status,
          tier: claudeCharge.tier,
          term: claudePlan.term,
          amountCents: claudeCharge.amountCents,
          coversFrom: claudeCharge.coversFrom,
          coversUntil: claudeCharge.coversUntil,
          taskStatus: claudeSeatTask.status,
          userId: user.id,
          memberName: user.name,
          firstName: user.firstName,
          email: user.email,
        })
        .from(claudeEmail)
        .innerJoin(claudeCharge, eq(claudeCharge.id, claudeEmail.chargeId))
        .innerJoin(claudePlan, eq(claudePlan.id, claudeCharge.planId))
        .innerJoin(user, eq(user.id, claudePlan.userId))
        .leftJoin(claudeSeatTask, eq(claudeSeatTask.chargeId, claudeCharge.id))
        .where(
          and(isNull(claudeEmail.sentAt), lte(claudeEmail.sendOn, today())),
        )
        .orderBy(asc(claudeEmail.createdAt), asc(claudeEmail.id)),

    markEmailSent: (id: string) =>
      database
        .update(claudeEmail)
        .set({ sentAt: new Date() })
        .where(eq(claudeEmail.id, id)),
  };
}

export type ClaudeStore = ReturnType<typeof createClaudeStore>;
export type DueEmail = Awaited<ReturnType<ClaudeStore["dueEmails"]>>[number];
