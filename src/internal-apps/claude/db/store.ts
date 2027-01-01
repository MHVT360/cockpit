import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  sql,
} from "drizzle-orm";
import type db from "@/db";
import { user } from "@/db/schema/auth";
import { newId } from "@/lib/id";
import {
  addDays,
  berlinToday,
  type Day,
  formatPeriod,
  nextBillingDay,
  type Period,
  type TierPrices,
} from "../lib/billing";
import {
  type ChargeKind,
  type EmailKind,
  type EndReason,
  isPaid,
  nextChargeStatus,
  type RefundReason,
} from "../lib/charges";
import { bookingBlocker } from "../lib/eligibility";
import type { EmailData } from "../lib/email-data";
import { isRejected, type PaymentGateway } from "../lib/gateway";
import {
  canKeepPlan,
  changeDay,
  failedRenewal,
  nextRenewal,
  paidThrough,
  quoteRetry,
  renewalPrice,
  settlePlan,
} from "../lib/plan-state";
import { type ClaudeTerm, type ClaudeTier, TIER_INFO } from "../lib/plans";
import type { ClaudeSettings } from "../lib/settings";
import {
  claudeCharge,
  claudeEmail,
  claudePlan,
  claudeRefund,
  claudeSeatReview,
  claudeSeatTask,
} from "./schema";

type Database = Pick<
  typeof db,
  "select" | "insert" | "update" | "delete" | "transaction"
>;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

type NewCharge = {
  kind: ChargeKind;
  tier: ClaudeTier;
  amountCents: number;
  covers: Period;
  isDifference?: boolean;
  mandateId: string;
  feeCents?: number;
};

type NewEmail = {
  kind: EmailKind;
  /** What the email is about. Twice the same key is the same email. */
  about: string;
  planId?: string;
  chargeId?: string;
  sendOn?: Day;
  data?: EmailData;
};

const SUBMITTABLE = ["created", "submitted", "confirmed", "paid_out"] as const;

/**
 * Every change to plans and payments goes through here. Each one locks the plan
 * first, so a click, a GoCardless report and the daily check cannot overlap.
 */
export function createClaudeStore(
  database: Database,
  gateway: PaymentGateway,
  today: () => Day = berlinToday,
  now: () => Date = () => new Date(),
) {
  const lockPlan = async (tx: Tx, planId: string) => {
    const [plan] = await tx
      .select()
      .from(claudePlan)
      .where(eq(claudePlan.id, planId))
      .for("update");
    return plan;
  };

  const lockOpenPlan = async (tx: Tx, userId: string) => {
    const [found] = await tx
      .select({ id: claudePlan.id })
      .from(claudePlan)
      .where(
        and(eq(claudePlan.userId, userId), ne(claudePlan.status, "ended")),
      );
    const plan = found && (await lockPlan(tx, found.id));
    return plan && plan.status !== "ended" ? plan : null;
  };

  const loadState = async (tx: Tx, plan: typeof claudePlan.$inferSelect) => {
    const charges = await tx
      .select({ charge: claudeCharge, refundId: claudeRefund.id })
      .from(claudeCharge)
      .leftJoin(claudeRefund, eq(claudeRefund.chargeId, claudeCharge.id))
      .where(eq(claudeCharge.planId, plan.id));
    const tasks = await tx
      .select({
        id: claudeSeatTask.id,
        chargeId: claudeSeatTask.chargeId,
        kind: claudeSeatTask.kind,
        status: claudeSeatTask.status,
      })
      .from(claudeSeatTask)
      .where(eq(claudeSeatTask.planId, plan.id));
    return {
      ...plan,
      charges: charges.map(({ charge, refundId }) => ({
        ...charge,
        hasRefund: refundId !== null,
      })),
      tasks,
    };
  };

  const queueEmails = async (tx: Tx | Database, emails: NewEmail[]) => {
    if (emails.length === 0) return;
    await tx
      .insert(claudeEmail)
      .values(
        emails.map(({ about, sendOn, ...email }) => ({
          id: newId("claudeEmail"),
          key: `${email.kind}:${about}`,
          sendOn: sendOn ?? today(),
          ...email,
        })),
      )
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
        feeCents: charge.feeCents ?? 0,
        consentedAt: now(),
        createdAt: now(),
      })
      .onConflictDoNothing()
      .returning({ id: claudeCharge.id });
    return row?.id ?? null;
  };

  const settle = async (tx: Tx, planId: string) => {
    const plan = await lockPlan(tx, planId);
    if (!plan) return;
    const state = await loadState(tx, plan);
    const changes = settlePlan(state, today());
    const { status, tier, endsOn, endReason, nextTier, changeOn } = changes;
    await tx
      .update(claudePlan)
      .set({
        status,
        tier,
        endsOn,
        endReason,
        nextTier,
        changeOn,
        endedAt: status === "ended" ? (plan.endedAt ?? now()) : null,
      })
      .where(eq(claudePlan.id, planId));
    if (changes.providedChargeIds.length > 0)
      await tx
        .update(claudeCharge)
        .set({ provided: true })
        .where(inArray(claudeCharge.id, changes.providedChargeIds));
    // First, because only one open task per payment is allowed.
    if (changes.cancelTaskIds.length > 0)
      await tx
        .update(claudeSeatTask)
        .set({ status: "cancelled" })
        .where(inArray(claudeSeatTask.id, changes.cancelTaskIds));
    if (changes.newTasks.length > 0)
      await tx
        .insert(claudeSeatTask)
        .values(
          changes.newTasks.map((task) => ({
            id: newId("claudeSeatTask"),
            planId,
            ...task,
          })),
        )
        .onConflictDoNothing();
    if (changes.refunds.length > 0)
      await tx
        .insert(claudeRefund)
        .values(
          changes.refunds.map((refund) => ({
            id: newId("claudeRefund"),
            amountCents:
              state.charges.find((charge) => charge.id === refund.chargeId)
                ?.amountCents ?? 0,
            ...refund,
          })),
        )
        .onConflictDoNothing();
    await queueEmails(tx, [
      ...changes.chargeEmails.map((email) => ({
        ...email,
        about: email.chargeId,
        planId,
      })),
      ...(changes.planEmail
        ? [
            {
              kind: changes.planEmail,
              about:
                changes.planEmail === "paused"
                  ? `${planId}:${today()}`
                  : planId,
              planId,
              data: { tier: plan.tier, endReason: endReason ?? undefined },
            },
          ]
        : []),
      ...(changes.newTasks.some((task) => task.chargeId === null)
        ? [{ kind: "seat_changes" as const, about: today() }]
        : []),
    ]);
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
      // Renewals were announced before. The member did not just click anything.
      if (charge.kind !== "renewal")
        await queueEmails(tx, [
          { kind: "booked", about: chargeId, chargeId, planId: charge.planId },
        ]);
    });
    return "submitted";
  };

  const lockPlanOfTask = async (tx: Tx, taskId: string) => {
    const [found] = await tx
      .select({ planId: claudeSeatTask.planId })
      .from(claudeSeatTask)
      .where(eq(claudeSeatTask.id, taskId));
    return found ? lockPlan(tx, found.planId) : undefined;
  };

  const endNow = async (
    tx: Tx,
    plan: typeof claudePlan.$inferSelect,
    endReason: EndReason,
  ) => {
    await tx
      .update(claudePlan)
      .set({ status: "ended", endReason, endsOn: today(), endedAt: now() })
      .where(eq(claudePlan.id, plan.id));
    await queueEmails(tx, [
      {
        kind: "plan_ended",
        about: plan.id,
        planId: plan.id,
        data: { tier: plan.tier, endReason },
      },
    ]);
    await settle(tx, plan.id);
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
            createdAt: now(),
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
      /** Premium for this one period, then Standard again. */
      once = false,
    ): Promise<string | null> =>
      database.transaction(async (tx) => {
        const plan = await lockOpenPlan(tx, userId);
        if (plan?.status !== "active" || plan.tier !== "standard") return null;
        const { charges } = await loadState(tx, plan);
        if (
          charges.some(
            ({ kind, status, coversUntil }) =>
              kind === "upgrade" &&
              coversUntil > today() &&
              SUBMITTABLE.some((live) => live === status),
          )
        )
          return null;
        if (once && plan.term === "monthly")
          await tx
            .update(claudePlan)
            .set({
              nextTier: "standard",
              changeOn: charge.covers.end,
              changeRequestedAt: now(),
            })
            .where(eq(claudePlan.id, plan.id));
        return insertCharge(tx, plan.id, {
          ...charge,
          kind: "upgrade",
          tier: "premium",
        });
      }),

    /** Plans the end or the downgrade. Returns its first day, or null. */
    planChange: (
      userId: string,
      change: "cancel" | "downgrade",
      settings: ClaudeSettings,
      /** The day the member agreed to. */
      expected: Day,
    ): Promise<Day | null> =>
      database.transaction(async (tx) => {
        const plan = await lockOpenPlan(tx, userId);
        if (!plan || plan.term === "once" || plan.endsOn) return null;
        if (
          change === "downgrade" &&
          (plan.status !== "active" || plan.tier !== "premium" || plan.nextTier)
        )
          return null;
        const day = changeDay(await loadState(tx, plan), settings, today());
        if (!day || day !== expected) return null;
        await tx
          .update(claudePlan)
          .set(
            change === "cancel"
              ? {
                  endsOn: day,
                  endReason: "cancelled",
                  nextTier: null,
                  changeOn: null,
                  changeRequestedAt: now(),
                }
              : {
                  nextTier: "standard",
                  changeOn: day,
                  changeRequestedAt: now(),
                },
          )
          .where(eq(claudePlan.id, plan.id));
        await queueEmails(tx, [
          {
            kind: change === "cancel" ? "cancelled" : "downgraded",
            // Cancelling again after taking it back sends a new email.
            about: `${plan.id}:${newId("claudeEmail")}`,
            planId: plan.id,
            data: { tier: plan.tier, appliesFrom: day },
          },
        ]);
        return day;
      }),

    /** Takes back a planned end or downgrade before its deadline. */
    keepPlan: (userId: string, settings: ClaudeSettings): Promise<boolean> =>
      database.transaction(async (tx) => {
        const plan = await lockOpenPlan(tx, userId);
        if (!plan || !canKeepPlan(plan, settings, today())) return false;
        await tx
          .update(claudePlan)
          .set({
            endsOn: null,
            endReason: null,
            nextTier: null,
            changeOn: null,
            changeRequestedAt: null,
          })
          .where(eq(claudePlan.id, plan.id));
        return true;
      }),

    /** Debits a renewal again that the bank did not pay. */
    retryRenewal: (
      userId: string,
      retry: {
        mandateId: string;
        settings: ClaudeSettings;
        prices: readonly TierPrices[];
        /** What the member agreed to. */
        amountCents: number;
      },
    ): Promise<string | null> =>
      database.transaction(async (tx) => {
        const plan = await lockOpenPlan(tx, userId);
        if (!plan) return null;
        const state = await loadState(tx, plan);
        const quote = quoteRetry(state, retry.settings, retry.prices, today());
        if (!quote || quote.amountCents !== retry.amountCents) return null;
        return insertCharge(tx, plan.id, {
          kind: "renewal",
          mandateId: retry.mandateId,
          ...quote,
        });
      }),

    /** An admin ends a plan at once. Nothing is paid back by this alone. */
    endPlan: (planId: string) =>
      database.transaction(async (tx) => {
        const plan = await lockPlan(tx, planId);
        if (!plan || plan.status === "ended") return false;
        await endNow(tx, plan, "ended_by_admin");
        return true;
      }),

    /**
     * The daily step for one plan: ends it after someone left, announces the
     * next debit and creates it. Returns the payment to send to GoCardless.
     */
    advancePlan: (
      planId: string,
      settings: ClaudeSettings,
      prices: readonly TierPrices[],
    ): Promise<string | null> =>
      database.transaction(async (tx) => {
        const plan = await lockPlan(tx, planId);
        if (!plan || plan.status === "ended") return null;
        const [member] = await tx
          .select()
          .from(user)
          .where(eq(user.id, plan.userId));
        if (bookingBlocker(member) === "not_a_member") {
          const until = settings.keepAfterLeaving
            ? paidThrough((await loadState(tx, plan)).charges)
            : null;
          if (!until) {
            await endNow(tx, plan, "left_start");
            return null;
          }
          if (!plan.endsOn || plan.endsOn > until)
            await tx
              .update(claudePlan)
              .set({
                endsOn: until,
                endReason: "left_start",
                changeRequestedAt: now(),
              })
              .where(eq(claudePlan.id, planId));
        }
        await settle(tx, planId);
        const settled = await lockPlan(tx, planId);
        if (!settings.debitsEnabled || settled.status === "ended") return null;
        const state = await loadState(tx, settled);
        const renewal = nextRenewal(state, settings.billingDay);
        if (!renewal || failedRenewal(state)) return null;
        const { start } = renewal.covers;
        const amountCents = renewalPrice(renewal, settings.billingDay, prices);
        if (amountCents === null || start <= today()) return null;
        const debitOn = addDays(start, -settings.debitLeadDays);
        const data: EmailData = {
          tier: renewal.tier,
          amountCents,
          coversFrom: start,
          coversUntil: renewal.covers.end,
          debitOn: debitOn > today() ? debitOn : today(),
          changeBy: addDays(start, -settings.changeCutoffDays),
        };
        const about = `${planId}:${start}`;
        if (today() >= addDays(start, -settings.noticeDays))
          await queueEmails(tx, [
            { kind: "renewal_notice", about, planId, data },
          ]);
        if (today() < debitOn) return null;
        if (!member.gocardlessMandateId) {
          await queueEmails(tx, [
            { kind: "mandate_missing", about, planId, data },
          ]);
          return null;
        }
        return insertCharge(tx, planId, {
          kind: "renewal",
          amountCents,
          mandateId: member.gocardlessMandateId,
          ...renewal,
        });
      }),

    openPlanIds: async () =>
      (
        await database
          .select({ id: claudePlan.id })
          .from(claudePlan)
          .where(ne(claudePlan.status, "ended"))
          .orderBy(asc(claudePlan.createdAt))
      ).map((plan) => plan.id),

    /** Reminds the admins to check the seats before Claude renews. */
    async remindReview(settings: ClaudeSettings) {
      const renewsOn = nextBillingDay(today(), settings.billingDay);
      if (today() < addDays(renewsOn, -settings.reviewDays)) return false;
      const [seat] = await database
        .select({ id: claudePlan.id })
        .from(claudePlan)
        .where(isNotNull(claudePlan.seat))
        .limit(1);
      if (!seat) return false;
      await queueEmails(database, [
        {
          kind: "review_due",
          about: renewsOn,
          data: { appliesFrom: renewsOn },
        },
      ]);
      return true;
    },

    saveReview: async (review: {
      renewsOn: Day;
      standardSeats: number;
      premiumSeats: number;
      doneBy: string;
    }) => {
      const row = { ...review, doneAt: now() };
      await database
        .insert(claudeSeatReview)
        .values(row)
        .onConflictDoUpdate({ target: claudeSeatReview.renewsOn, set: row });
    },

    /** An admin decides to pay a payment back. Null if that is not possible. */
    addRefund: (chargeId: string, reason: RefundReason = "admin_decision") =>
      database.transaction(async (tx) => {
        const [charge] = await tx
          .select()
          .from(claudeCharge)
          .where(eq(claudeCharge.id, chargeId));
        if (!charge || !isPaid(charge.status)) return null;
        const [refund] = await tx
          .insert(claudeRefund)
          .values({
            id: newId("claudeRefund"),
            chargeId,
            amountCents: charge.amountCents,
            reason,
          })
          .onConflictDoNothing()
          .returning({ id: claudeRefund.id });
        return refund?.id ?? null;
      }),

    /** Sends the money back. Clicking twice pays back once. */
    async sendRefund(
      refundId: string,
      adminId: string,
    ): Promise<"sent" | "rejected" | "unknown" | "not_open"> {
      const [row] = await database
        .select({ refund: claudeRefund, charge: claudeCharge })
        .from(claudeRefund)
        .innerJoin(claudeCharge, eq(claudeCharge.id, claudeRefund.chargeId))
        .where(eq(claudeRefund.id, refundId));
      if (
        !row ||
        row.refund.status === "sent" ||
        !isPaid(row.charge.status) ||
        !row.charge.gocardlessPaymentId
      )
        return "not_open";
      let gocardlessRefundId: string;
      try {
        const refund = await gateway.refund({
          paymentId: row.charge.gocardlessPaymentId,
          amountCents: row.refund.amountCents,
          idempotencyKey: `${refundId}_${row.refund.attempt}`,
        });
        gocardlessRefundId = refund.id;
      } catch (error) {
        console.error(`[claude] refund ${refundId} was not created`, error);
        return isRejected(error) ? "rejected" : "unknown";
      }
      await database.transaction(async (tx) => {
        await tx
          .update(claudeRefund)
          .set({ status: "sent", gocardlessRefundId, sentBy: adminId })
          .where(
            and(
              eq(claudeRefund.id, refundId),
              eq(claudeRefund.attempt, row.refund.attempt),
            ),
          );
        await queueEmails(tx, [
          {
            kind: "refunded",
            about: `${refundId}:${row.refund.attempt}`,
            planId: row.charge.planId,
            chargeId: row.charge.id,
          },
        ]);
      });
      return "sent";
    },

    /** False if the refund does not belong to the Claude app. */
    async applyRefundReport(gocardlessRefundId: string, action: string) {
      const [refund] = await database
        .select({ id: claudeRefund.id, status: claudeRefund.status })
        .from(claudeRefund)
        .where(eq(claudeRefund.gocardlessRefundId, gocardlessRefundId));
      if (!refund) return false;
      // The bank did not take the money, so an admin has to try again.
      if (
        refund.status === "sent" &&
        ["failed", "bounced", "funds_returned"].includes(action)
      )
        await database
          .update(claudeRefund)
          .set({
            status: "failed",
            gocardlessRefundId: null,
            attempt: sql`${claudeRefund.attempt} + 1`,
          })
          .where(eq(claudeRefund.gocardlessRefundId, gocardlessRefundId));
      return true;
    },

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

    /** An admin made the change in Claude. Null if it is not open any more. */
    completeTask: (taskId: string, adminId: string) =>
      database.transaction(async (tx) => {
        const plan = await lockPlanOfTask(tx, taskId);
        if (!plan) return null;
        const [task] = await tx
          .update(claudeSeatTask)
          .set({ status: "done", doneAt: now(), doneBy: adminId })
          .where(
            and(
              eq(claudeSeatTask.id, taskId),
              eq(claudeSeatTask.status, "open"),
              lte(claudeSeatTask.dueOn, today()),
            ),
          )
          .returning();
        if (!task) return null;
        if (!task.chargeId) {
          const seat = task.kind === "downgrade" ? "standard" : null;
          await tx
            .update(claudePlan)
            .set({ seat })
            .where(eq(claudePlan.id, plan.id));
          return { userId: plan.userId, tier: seat, kind: task.kind };
        }
        const [charge] = await tx
          .update(claudeCharge)
          .set({ provided: true })
          .where(eq(claudeCharge.id, task.chargeId))
          .returning({ tier: claudeCharge.tier });
        await tx
          .update(claudePlan)
          .set({
            tier: charge.tier,
            seat: charge.tier,
            status: "active",
            activatedAt: plan.activatedAt ?? now(),
          })
          .where(eq(claudePlan.id, plan.id));
        await queueEmails(tx, [
          {
            kind: "access_ready",
            about: task.chargeId,
            chargeId: task.chargeId,
            planId: plan.id,
          },
        ]);
        await settle(tx, plan.id);
        return { userId: plan.userId, tier: charge.tier, kind: task.kind };
      }),

    /**
     * Takes back "Mark as done" after a wrong click. Only for the latest change
     * of a plan and only on the same day, before anything builds on it.
     */
    reopenTask: (taskId: string) =>
      database.transaction(async (tx) => {
        const plan = await lockPlanOfTask(tx, taskId);
        if (!plan) return null;
        const [latest] = await tx
          .select()
          .from(claudeSeatTask)
          .where(
            and(
              eq(claudeSeatTask.planId, plan.id),
              eq(claudeSeatTask.status, "done"),
            ),
          )
          .orderBy(desc(claudeSeatTask.doneAt))
          .limit(1);
        if (
          latest?.id !== taskId ||
          !latest.doneAt ||
          berlinToday(latest.doneAt) !== today()
        )
          return null;
        const { kind, chargeId } = latest;
        const ended = plan.status === "ended";
        // After an ended plan, only its removal can be taken back.
        if (ended && kind !== "remove") return null;
        await tx
          .update(claudeSeatTask)
          .set({ status: "open", doneAt: null, doneBy: null })
          .where(eq(claudeSeatTask.id, taskId));
        if (chargeId)
          await tx
            .update(claudeCharge)
            .set({ provided: false })
            .where(eq(claudeCharge.id, chargeId));
        await tx
          .update(claudePlan)
          .set(
            kind === "new_seat"
              ? { seat: null, status: "setup" }
              : kind === "upgrade"
                ? { seat: "standard", tier: "standard" }
                : { seat: kind === "downgrade" ? "premium" : plan.tier },
          )
          .where(eq(claudePlan.id, plan.id));
        if (chargeId)
          await tx
            .delete(claudeEmail)
            .where(
              and(
                eq(claudeEmail.key, `access_ready:${chargeId}`),
                isNull(claudeEmail.sentAt),
              ),
            );
        return { userId: plan.userId, kind };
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
          data: claudeEmail.data,
          charge: {
            kind: claudeCharge.kind,
            status: claudeCharge.status,
            tier: claudeCharge.tier,
            amountCents: claudeCharge.amountCents,
            coversFrom: claudeCharge.coversFrom,
            coversUntil: claudeCharge.coversUntil,
            provided: claudeCharge.provided,
          },
          plan: {
            status: claudePlan.status,
            term: claudePlan.term,
          },
          taskStatus: claudeSeatTask.status,
          member: {
            id: user.id,
            name: user.name,
            firstName: user.firstName,
            email: user.email,
          },
        })
        .from(claudeEmail)
        .leftJoin(claudeCharge, eq(claudeCharge.id, claudeEmail.chargeId))
        .leftJoin(claudePlan, eq(claudePlan.id, claudeEmail.planId))
        .leftJoin(user, eq(user.id, claudePlan.userId))
        .leftJoin(
          claudeSeatTask,
          and(
            eq(claudeSeatTask.chargeId, claudeCharge.id),
            ne(claudeSeatTask.status, "cancelled"),
          ),
        )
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
