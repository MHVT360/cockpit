import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { schema } from "@/db/schema";
import { user } from "@/db/schema/auth";
import { newId } from "@/lib/id";
import type { NewPayment, PaymentGateway } from "../lib/gateway";
import {
  claudeCharge,
  claudeEmail,
  claudePlan,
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
  };
  return {
    gateway,
    payments,
    failWith: (error: unknown) => {
      fail = error;
    },
    loseAnswers: (lose: boolean) => {
      loseAnswer = lose;
    },
  };
}

async function setup(today = "2027-01-05") {
  const clock = { today };
  const gc = fakeGoCardless();
  const store = createClaudeStore(database, gc.gateway, () => clock.today);
  const userId = newId("user");
  await database.insert(user).values({
    id: userId,
    name: "QA Member",
    firstName: "QA",
    lastName: "Member",
    email: `${userId.toLowerCase()}@example.com`,
    status: "member",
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
  return {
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
          emails.filter((e) => e.userId === t.userId).map((e) => e.kind),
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
      (await t.store.dueEmails()).filter((email) => email.userId === t.userId);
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

  it("ignores payments that are not from this app", async () => {
    const t = await setup();
    assert.equal(
      await t.store.applyPaymentReport("PM_membership", "confirmed"),
      false,
    );
  });
});
