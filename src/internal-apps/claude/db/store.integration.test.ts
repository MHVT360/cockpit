import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { schema } from "@/db/schema";
import { user } from "@/db/schema/auth";
import { newId } from "@/lib/id";
import { addDays } from "../lib/billing";
import type { NewPayment, PaymentGateway } from "../lib/gateway";
import { DEFAULT_SETTINGS } from "../lib/settings";
import {
  claudeCharge,
  claudeEmail,
  claudePlan,
  claudeRefund,
  claudeSeatTask,
} from "./schema";
import { createClaudeStore } from "./store";

process.env.NEXT_PUBLIC_COCKPIT_URL ??= "https://cockpit.example";

const connectionString = process.env.CLAUDE_TEST_DATABASE_URL;
if (connectionString) {
  const url = new URL(connectionString);
  if (
    !["localhost", "127.0.0.1", "::1"].includes(url.hostname) ||
    !/^\/start_cockpit_claude_qa/.test(url.pathname)
  )
    throw new Error("Claude integration tests need their own local database.");
}
const pool = new Pool({ connectionString });
const database = drizzle({ client: pool, schema });

/** Behaves like GoCardless: the same key always gives the same payment. */
function fakeGoCardless() {
  const payments = new Map<string, NewPayment & { status: string }>();
  const refunds = new Set<string>();
  let fail: unknown = null;
  let loseAnswer = false;
  const gateway: PaymentGateway = {
    async create(payment) {
      if (fail) throw fail;
      const id = `PM_${payment.idempotencyKey}`;
      if (!payments.has(id))
        payments.set(id, { ...payment, status: "pending_submission" });
      if (loseAnswer) throw new Error("timeout");
      return { id };
    },
    status: async (id) => payments.get(id)?.status ?? null,
    async refund({ idempotencyKey }) {
      if (fail) throw fail;
      refunds.add(idempotencyKey);
      return { id: `RF_${idempotencyKey}` };
    },
  };
  return {
    gateway,
    payments,
    refunds,
    failWith: (error: unknown) => {
      fail = error;
    },
    loseAnswers: (lose: boolean) => {
      loseAnswer = lose;
    },
  };
}

const PRICES = [
  { effectiveFrom: "2027-01-01", standardCents: 1100, premiumCents: 5400 },
];

async function setup(today = "2027-01-05") {
  const clock = { today };
  const gc = fakeGoCardless();
  const store = createClaudeStore(
    database,
    gc.gateway,
    () => clock.today,
    () => new Date(`${clock.today}T12:00:00Z`),
  );
  const userId = newId("user");
  await database.insert(user).values({
    id: userId,
    name: "QA Member",
    firstName: "QA",
    lastName: "Member",
    email: `${userId.toLowerCase()}@example.com`,
    status: "member",
    legalMembershipState: "active_member",
    gocardlessMandateId: "MD_QA",
  });
  const book = () =>
    store.book({
      userId,
      term: "monthly",
      charge: {
        tier: "standard",
        amountCents: 958,
        covers: { start: clock.today, end: "2027-02-01" },
        mandateId: "MD_QA",
      },
    });
  const booked = async () => {
    const id = await book();
    assert.ok(id);
    assert.equal(await store.submit(id), "submitted");
    return id;
  };
  const plan = async () =>
    (
      await database
        .select()
        .from(claudePlan)
        .where(eq(claudePlan.userId, userId))
    )[0];
  const tasks = async (chargeId: string) =>
    database
      .select()
      .from(claudeSeatTask)
      .where(eq(claudeSeatTask.chargeId, chargeId));
  const emails = async (chargeId: string) =>
    (
      await database
        .select({ kind: claudeEmail.kind })
        .from(claudeEmail)
        .where(eq(claudeEmail.chargeId, chargeId))
    )
      .map((email) => email.kind)
      .sort();
  const activate = async () => {
    const id = await booked();
    await store.applyPaymentReport(`PM_${id}`, "confirmed");
    const [task] = await tasks(id);
    assert.ok(await store.completeTask(task.id, userId));
    return id;
  };
  const settings = { ...DEFAULT_SETTINGS, debitsEnabled: true };
  /** The daily check of every day up to `day`. Returns the last new payment. */
  const runUntil = async (day: string) => {
    let last: string | null = null;
    while (clock.today < day) {
      clock.today = addDays(clock.today, 1);
      const id = await store.advancePlan((await plan()).id, settings, PRICES);
      if (id) {
        await store.submit(id);
        last = id;
      }
    }
    return last;
  };
  const openTasks = async () =>
    database
      .select()
      .from(claudeSeatTask)
      .where(
        and(
          eq(claudeSeatTask.planId, (await plan()).id),
          eq(claudeSeatTask.status, "open"),
        ),
      );
  const planEmails = async () =>
    (
      await database
        .select({ kind: claudeEmail.kind })
        .from(claudeEmail)
        .where(eq(claudeEmail.planId, (await plan()).id))
    ).map((email) => email.kind);
  const pay = (id: string | null, status = "confirmed") => {
    assert.ok(id);
    return store.applyPaymentReport(`PM_${id}`, status);
  };
  return {
    settings,
    runUntil,
    openTasks,
    planEmails,
    pay,
    clock,
    gc,
    store,
    userId,
    book,
    booked,
    plan,
    tasks,
    emails,
    activate,
  };
}

describe("Claude plans in PostgreSQL", { skip: !connectionString }, () => {
  after(() => pool.end());

  it("goes from booking to access", async () => {
    const t = await setup();
    const id = await t.booked();
    const payment = t.gc.payments.get(`PM_${id}`);
    assert.equal(payment?.amountCents, 958);
    assert.equal(payment?.description, "Claude Standard, 5 to 31 January 2027");
    assert.equal((await t.plan()).status, "pending");
    assert.deepEqual(await t.tasks(id), []);

    assert.equal(
      await t.store.applyPaymentReport(`PM_${id}`, "confirmed"),
      true,
    );
    assert.equal((await t.plan()).status, "setup");
    const [task] = await t.tasks(id);
    assert.ok(await t.store.completeTask(task.id, t.userId));
    assert.equal((await t.plan()).status, "active");
    assert.equal(await t.store.completeTask(task.id, t.userId), null);
    assert.deepEqual(await t.emails(id), [
      "access_ready",
      "booked",
      "task_open",
    ]);
  });

  it("books and debits once when clicked many times", async () => {
    const t = await setup();
    const ids = (await Promise.all([t.book(), t.book(), t.book()])).filter(
      (id) => id !== null,
    );
    assert.equal(ids.length, 1);
    await Promise.all([t.store.submit(ids[0]), t.store.submit(ids[0])]);
    assert.equal(t.gc.payments.size, 1);
  });

  it("creates one task when the same report arrives many times", async () => {
    const t = await setup();
    const id = await t.booked();
    await Promise.all(
      ["confirmed", "confirmed", "submitted", "paid_out"].map((status) =>
        t.store.applyPaymentReport(`PM_${id}`, status),
      ),
    );
    assert.equal((await t.tasks(id)).length, 1);
    const [charge] = await database
      .select()
      .from(claudeCharge)
      .where(eq(claudeCharge.id, id));
    assert.equal(charge.status, "paid_out");
  });

  it("buys no seat after a failed payment and allows a new booking", async () => {
    const t = await setup();
    const id = await t.booked();
    await t.store.applyPaymentReport(`PM_${id}`, "failed");
    assert.equal((await t.plan()).status, "ended");
    assert.deepEqual(await t.tasks(id), []);
    assert.ok(await t.book());
  });

  it("closes the task when a confirmed payment fails late", async () => {
    const t = await setup();
    const id = await t.booked();
    await t.store.applyPaymentReport(`PM_${id}`, "confirmed");
    await t.store.applyPaymentReport(`PM_${id}`, "failed");
    const [task] = await t.tasks(id);
    assert.equal(task.status, "cancelled");
    assert.equal(await t.store.completeTask(task.id, t.userId), null);
    assert.equal((await t.plan()).status, "ended");
  });

  it("ends the plan when GoCardless refuses the debit", async () => {
    const t = await setup();
    t.gc.failWith({ code: 422 });
    const id = await t.book();
    assert.ok(id);
    assert.equal(await t.store.submit(id), "rejected");
    assert.equal((await t.plan()).status, "ended");
  });

  it("finds a debit whose answer got lost instead of debiting twice", async () => {
    const t = await setup();
    t.gc.loseAnswers(true);
    const id = await t.book();
    assert.ok(id);
    assert.equal(await t.store.submit(id), "unknown");
    assert.equal((await t.plan()).status, "pending");
    t.gc.loseAnswers(false);
    await t.store.syncCharge({ id, gocardlessPaymentId: null });
    assert.equal(t.gc.payments.size, 1);
    const payment = t.gc.payments.get(`PM_${id}`);
    assert.ok(payment);
    payment.status = "confirmed";
    await t.store.syncCharge({ id, gocardlessPaymentId: `PM_${id}` });
    assert.equal((await t.plan()).status, "setup");
  });

  it("does not let an admin set up a late booking too early", async () => {
    const t = await setup("2027-01-25");
    const id = await t.store.book({
      userId: t.userId,
      term: "monthly",
      charge: {
        tier: "standard",
        amountCents: 1100,
        covers: { start: "2027-02-01", end: "2027-03-01" },
        mandateId: "MD_QA",
      },
    });
    assert.ok(id);
    await t.store.submit(id);
    await t.store.applyPaymentReport(`PM_${id}`, "confirmed");
    const [task] = await t.tasks(id);
    assert.equal(await t.store.completeTask(task.id, t.userId), null);
    const due = () =>
      t.store
        .dueEmails()
        .then((emails) =>
          emails.filter((e) => e.member?.id === t.userId).map((e) => e.kind),
        );
    assert.deepEqual(await due(), ["booked"]);
    t.clock.today = "2027-02-01";
    assert.deepEqual(await due(), ["booked", "task_open"]);
    assert.ok(await t.store.completeTask(task.id, t.userId));
  });

  it("upgrades once and keeps Standard until Premium is set up", async () => {
    const t = await setup();
    const covers = { start: "2027-01-12", end: "2027-02-01" };
    const upgrade = () =>
      t.store.upgrade(t.userId, {
        amountCents: 2774,
        covers,
        isDifference: true,
        mandateId: "MD_QA",
      });
    assert.equal(await upgrade(), null);
    await t.activate();
    t.clock.today = covers.start;
    const ids = (await Promise.all([upgrade(), upgrade()])).filter(
      (id) => id !== null,
    );
    assert.equal(ids.length, 1);
    await t.store.submit(ids[0]);
    await t.store.applyPaymentReport(`PM_${ids[0]}`, "confirmed");
    assert.equal((await t.plan()).tier, "standard");
    const [task] = await t.tasks(ids[0]);
    assert.ok(await t.store.completeTask(task.id, t.userId));
    assert.equal((await t.plan()).tier, "premium");
  });

  it("keeps Standard after a failed upgrade and allows another try", async () => {
    const t = await setup();
    await t.activate();
    const upgrade = () =>
      t.store.upgrade(t.userId, {
        amountCents: 2774,
        covers: { start: "2027-01-12", end: "2027-02-01" },
        isDifference: true,
        mandateId: "MD_QA",
      });
    const id = await upgrade();
    assert.ok(id);
    await t.store.submit(id);
    await t.store.applyPaymentReport(`PM_${id}`, "failed");
    const plan = await t.plan();
    assert.equal(plan.status, "active");
    assert.equal(plan.tier, "standard");
    assert.ok(await upgrade());
  });

  it("writes every email with the right reader, and none for a dropped task", async () => {
    const { composeEmail } = await import("../lib/compose-email");
    const t = await setup();
    const id = await t.booked();
    await t.store.applyPaymentReport(`PM_${id}`, "confirmed");
    const mine = async () =>
      (await t.store.dueEmails()).filter(
        (email) => email.member?.id === t.userId,
      );
    const before = (await mine()).map((email) =>
      composeEmail(email, "https://cockpit.example"),
    );
    assert.deepEqual(
      before.map((email) => [email?.subject, email?.toAdmins]),
      [
        ["You booked Claude Standard", false],
        ["Claude: set up QA Member", true],
      ],
    );
    await t.store.applyPaymentReport(`PM_${id}`, "failed");
    const subjects = (await mine()).map(
      (email) => composeEmail(email, "https://cockpit.example")?.subject,
    );
    assert.deepEqual(subjects, [
      undefined,
      undefined,
      "Your Claude payment did not go through",
    ]);
  });

  it("runs through a whole month change", async () => {
    const t = await setup();
    await t.activate();
    assert.equal(await t.runUntil("2027-01-19"), null);
    assert.ok((await t.planEmails()).includes("renewal_notice"));
    const renewal = await t.runUntil("2027-01-20");
    const payment = t.gc.payments.get(`PM_${renewal}`);
    assert.equal(payment?.amountCents, 1100);
    assert.equal(
      payment?.description,
      "Claude Standard, 1 to 28 February 2027",
    );
    assert.equal(await t.runUntil("2027-01-27"), null, "debits only once");
    await t.pay(renewal);
    await t.runUntil("2027-02-02");
    assert.equal((await t.plan()).status, "active");
    assert.deepEqual(await t.openTasks(), []);
    assert.ok(await t.runUntil("2027-02-17"), "debits March");
  });

  it("debits once when two checks run at the same time", async () => {
    const t = await setup();
    await t.activate();
    t.clock.today = "2027-01-20";
    const { id } = await t.plan();
    const ids = await Promise.all([
      t.store.advancePlan(id, t.settings, PRICES),
      t.store.advancePlan(id, t.settings, PRICES),
    ]);
    assert.equal(ids.filter((charge) => charge !== null).length, 1);
  });

  it("debits nobody while debits are switched off", async () => {
    const t = await setup();
    await t.activate();
    t.settings.debitsEnabled = false;
    assert.equal(await t.runUntil("2027-01-31"), null);
    await t.runUntil("2027-02-01");
    assert.equal((await t.plan()).endReason, "not_debited");
  });

  it("cancels at the end of the month and can be taken back", async () => {
    const t = await setup();
    await t.activate();
    const cancel = (day: string) =>
      t.store.planChange(t.userId, "cancel", t.settings, day);
    t.clock.today = "2027-01-15";
    assert.equal(await cancel("2027-03-01"), null, "not another day");
    assert.equal(await cancel("2027-02-01"), "2027-02-01");
    assert.equal(await cancel("2027-02-01"), null);
    assert.equal(await t.store.keepPlan(t.userId, t.settings), true);
    assert.equal(await cancel("2027-02-01"), "2027-02-01");
    t.clock.today = "2027-01-19";
    assert.equal(await t.store.keepPlan(t.userId, t.settings), false);
    assert.equal(await t.runUntil("2027-01-31"), null, "nothing is debited");
    assert.equal((await t.plan()).status, "active");
    await t.runUntil("2027-02-01");
    const plan = await t.plan();
    assert.equal(plan.status, "ended");
    assert.equal(plan.endReason, "cancelled");
    const [task] = await t.openTasks();
    assert.equal(task.kind, "remove");
    assert.ok(await t.store.completeTask(task.id, t.userId));
    assert.equal((await t.plan()).seat, null);
  });

  it("gives Premium for one month and then Standard again", async () => {
    const t = await setup();
    await t.activate();
    const id = await t.store.upgrade(
      t.userId,
      {
        amountCents: 3745,
        covers: { start: "2027-01-05", end: "2027-02-01" },
        isDifference: true,
        mandateId: "MD_QA",
      },
      true,
    );
    assert.ok(id);
    await t.store.submit(id);
    await t.pay(id);
    await t.store.completeTask((await t.openTasks())[0].id, t.userId);
    assert.equal((await t.plan()).tier, "premium");
    const renewal = await t.runUntil("2027-01-20");
    assert.equal(t.gc.payments.get(`PM_${renewal}`)?.amountCents, 1100);
    await t.pay(renewal);
    await t.runUntil("2027-02-01");
    const plan = await t.plan();
    assert.deepEqual([plan.tier, plan.seat], ["standard", "premium"]);
    const [task] = await t.openTasks();
    assert.equal(task.kind, "downgrade");
    await t.store.completeTask(task.id, t.userId);
    assert.equal((await t.plan()).seat, "standard");
  });

  it("offers a second try, pauses on the billing day and starts again", async () => {
    const t = await setup();
    await t.activate();
    await t.pay(await t.runUntil("2027-01-20"), "failed");
    assert.equal(await t.runUntil("2027-01-29"), null, "no silent retry");
    const retry = (amountCents: number) =>
      t.store.retryRenewal(t.userId, {
        mandateId: "MD_QA",
        settings: { ...t.settings, failedDebitFeeCents: 500 },
        prices: PRICES,
        amountCents,
      });
    assert.equal(await retry(1100), null, "the fee was not agreed");
    const second = await retry(1600);
    assert.ok(second);
    await t.store.submit(second);
    await t.runUntil("2027-02-01");
    assert.equal((await t.plan()).status, "pending");
    const [remove] = await t.openTasks();
    await t.store.completeTask(remove.id, t.userId);
    t.clock.today = "2027-02-03";
    await t.pay(second);
    const [task] = await t.openTasks();
    assert.equal(task.kind, "new_seat");
    await t.store.completeTask(task.id, t.userId);
    const plan = await t.plan();
    assert.deepEqual([plan.status, plan.seat], ["active", "standard"]);
    assert.ok((await t.planEmails()).includes("paused"));
  });

  it("pays a late upgrade back once when the month is not paid", async () => {
    const t = await setup();
    await t.activate();
    const renewal = await t.runUntil("2027-01-20");
    const id = await t.store.upgrade(t.userId, {
      amountCents: 4300,
      covers: { start: "2027-02-01", end: "2027-03-01" },
      isDifference: true,
      mandateId: "MD_QA",
    });
    assert.ok(id);
    await t.store.submit(id);
    await t.pay(id);
    await t.pay(renewal, "failed");
    await t.runUntil("2027-02-03");
    const refund = async () =>
      (
        await database
          .select()
          .from(claudeRefund)
          .where(eq(claudeRefund.chargeId, id))
      )[0];
    const due = await refund();
    assert.deepEqual([due.status, due.amountCents], ["due", 4300]);
    t.gc.failWith({ code: 422 });
    assert.equal(await t.store.sendRefund(due.id, t.userId), "rejected");
    t.gc.failWith(null);
    await Promise.all([
      t.store.sendRefund(due.id, t.userId),
      t.store.sendRefund(due.id, t.userId),
    ]);
    assert.equal(t.gc.refunds.size, 1);
    assert.equal(await t.store.sendRefund(due.id, t.userId), "not_open");
    const sent = await refund();
    assert.ok(sent.gocardlessRefundId);
    assert.equal(
      await t.store.applyRefundReport(sent.gocardlessRefundId, "failed"),
      true,
    );
    assert.equal((await refund()).status, "failed");
    assert.equal(await t.store.sendRefund(due.id, t.userId), "sent");
    assert.equal(t.gc.refunds.size, 2);
  });

  it("ends the plan when someone leaves START", async () => {
    for (const keepAfterLeaving of [false, true]) {
      const t = await setup();
      await t.activate();
      t.settings.keepAfterLeaving = keepAfterLeaving;
      await database
        .update(user)
        .set({ status: "alumni", gocardlessMandateId: null })
        .where(eq(user.id, t.userId));
      assert.equal(await t.runUntil("2027-01-25"), null);
      assert.equal(
        (await t.plan()).status,
        keepAfterLeaving ? "active" : "ended",
      );
      await t.runUntil("2027-02-01");
      const plan = await t.plan();
      assert.deepEqual([plan.status, plan.endReason], ["ended", "left_start"]);
      assert.deepEqual(
        (await t.openTasks()).map((task) => task.kind),
        ["remove"],
      );
    }
  });

  it("waits for a new direct debit and debits once it is there", async () => {
    const t = await setup();
    await t.activate();
    const mandate = (id: string | null) =>
      database
        .update(user)
        .set({ gocardlessMandateId: id })
        .where(eq(user.id, t.userId));
    await mandate(null);
    assert.equal(await t.runUntil("2027-01-22"), null);
    assert.equal(
      (await t.planEmails()).filter((kind) => kind === "mandate_missing")
        .length,
      1,
    );
    await mandate("MD_NEW");
    const id = await t.runUntil("2027-01-23");
    assert.equal(t.gc.payments.get(`PM_${id}`)?.mandateId, "MD_NEW");
  });

  it("takes back a wrong click only on the same day", async () => {
    const t = await setup();
    const id = await t.activate();
    const [task] = await t.tasks(id);
    assert.ok(await t.store.reopenTask(task.id));
    const plan = await t.plan();
    assert.deepEqual([plan.status, plan.seat], ["setup", null]);
    assert.ok(await t.store.completeTask(task.id, t.userId));
    t.clock.today = "2027-01-06";
    assert.equal(await t.store.reopenTask(task.id), null);
  });

  it("writes all emails about a plan", async () => {
    const { composeEmail } = await import("../lib/compose-email");
    const t = await setup();
    await t.activate();
    await t.store.planChange(t.userId, "cancel", t.settings, "2027-02-01");
    await t.runUntil("2027-02-01");
    await t.store.remindReview(t.settings);
    const due = (await t.store.dueEmails()).filter(
      (email) => !email.member || email.member.id === t.userId,
    );
    const subjects = due.map(
      (email) => composeEmail(email, "https://cockpit.example")?.subject,
    );
    for (const expected of [
      "You cancelled Claude Standard",
      "Claude Standard has ended",
      "Claude: seats to remove or downgrade",
    ])
      assert.ok(subjects.includes(expected), expected);
  });

  it("ignores payments that are not from this app", async () => {
    const t = await setup();
    assert.equal(
      await t.store.applyPaymentReport("PM_membership", "confirmed"),
      false,
    );
  });
});
