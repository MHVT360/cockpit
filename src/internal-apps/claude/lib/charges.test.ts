import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ChargeStatus, nextChargeStatus, settlePlan } from "./charges";
import { isRejected } from "./gateway";

describe("payment reports", () => {
  const cases: [ChargeStatus, string, ChargeStatus | null][] = [
    ["created", "submitted", "submitted"],
    ["created", "confirmed", "confirmed"],
    ["confirmed", "submitted", null],
    ["confirmed", "confirmed", null],
    ["confirmed", "failed", "failed"],
    ["paid_out", "charged_back", "charged_back"],
    ["paid_out", "confirmed", null],
    ["failed", "confirmed", null],
    ["created", "pending_submission", null],
  ];
  for (const [current, reported, expected] of cases)
    it(`${current} + ${reported}`, () =>
      assert.equal(nextChargeStatus(current, reported), expected));
});

const charge = (
  status: ChargeStatus,
  overrides: Partial<Parameters<typeof settlePlan>[0]["charges"][number]> = {},
) => ({
  id: "initial",
  kind: "initial" as const,
  status,
  coversFrom: "2027-01-05",
  coversUntil: "2027-02-01",
  isDifference: false,
  ...overrides,
});
const emailKinds = (changes: ReturnType<typeof settlePlan>) =>
  changes.emails.map((email) => email.kind);

describe("what follows from payments", () => {
  it("buys no seat before the payment is confirmed", () => {
    const changes = settlePlan(
      { status: "pending", charges: [charge("submitted")], tasks: [] },
      "2027-01-08",
    );
    assert.equal(changes.status, "pending");
    assert.deepEqual(changes.newTasks, []);
  });

  it("asks for a seat once it is confirmed", () => {
    const changes = settlePlan(
      { status: "pending", charges: [charge("confirmed")], tasks: [] },
      "2027-01-12",
    );
    assert.equal(changes.status, "setup");
    assert.deepEqual(changes.newTasks, [
      { chargeId: "initial", kind: "new_seat", dueOn: "2027-01-12" },
    ]);
    assert.deepEqual(emailKinds(changes), ["task_open"]);
  });

  it("waits for the first paid day of a late booking", () => {
    const changes = settlePlan(
      {
        status: "pending",
        charges: [charge("confirmed", { coversFrom: "2027-02-01" })],
        tasks: [],
      },
      "2027-01-28",
    );
    assert.equal(changes.newTasks[0].dueOn, "2027-02-01");
    assert.equal(changes.emails[0].sendOn, "2027-02-01");
  });

  it("ends the plan when the first payment fails", () => {
    const changes = settlePlan(
      { status: "pending", charges: [charge("failed")], tasks: [] },
      "2027-01-12",
    );
    assert.equal(changes.status, "ended");
    assert.equal(changes.endReason, "payment_failed");
    assert.deepEqual(emailKinds(changes), ["payment_failed"]);
  });

  it("drops the task when a confirmed payment fails before the seat is bought", () => {
    const changes = settlePlan(
      {
        status: "setup",
        charges: [charge("failed")],
        tasks: [{ id: "task", chargeId: "initial", status: "open" }],
      },
      "2027-01-12",
    );
    assert.equal(changes.status, "ended");
    assert.deepEqual(changes.cancelTaskIds, ["task"]);
  });

  it("leaves the decision to the admins when the seat is already bought", () => {
    const changes = settlePlan(
      {
        status: "active",
        charges: [charge("charged_back")],
        tasks: [{ id: "task", chargeId: "initial", status: "done" }],
      },
      "2027-01-12",
    );
    assert.equal(changes.status, "active");
    assert.deepEqual(emailKinds(changes), [
      "payment_failed",
      "payment_returned",
    ]);
  });

  const late = { coversFrom: "2027-02-01", coversUntil: "2027-03-01" };
  const lateUpgrade = (renewal: ChargeStatus, upgrade: ChargeStatus) =>
    settlePlan(
      {
        status: "active",
        charges: [
          charge("paid_out"),
          charge(renewal, { id: "renewal", kind: "renewal", ...late }),
          charge(upgrade, {
            id: "upgrade",
            kind: "upgrade",
            isDifference: true,
            ...late,
          }),
        ],
        tasks: [{ id: "task", chargeId: "initial", status: "done" }],
      },
      "2027-01-29",
    );

  it("upgrades late only when both payments are confirmed", () => {
    assert.equal(lateUpgrade("submitted", "confirmed").newTasks.length, 0);
    assert.equal(lateUpgrade("confirmed", "submitted").newTasks.length, 0);
    assert.deepEqual(lateUpgrade("confirmed", "confirmed").newTasks, [
      { chargeId: "upgrade", kind: "upgrade", dueOn: "2027-02-01" },
    ]);
  });

  it("keeps Standard when only the upgrade fails", () => {
    const changes = lateUpgrade("confirmed", "failed");
    assert.equal(changes.status, "active");
    assert.deepEqual(emailKinds(changes), ["payment_failed"]);
  });
});

describe("isRejected", () => {
  it("only trusts a clear refusal", () => {
    assert.equal(isRejected({ code: 422 }), true);
    assert.equal(isRejected({ code: 500 }), false);
    assert.equal(isRejected({ code: 429 }), false);
    assert.equal(isRejected({ code: "ETIMEDOUT" }), false);
    assert.equal(isRejected(new Error("no answer")), false);
  });
});
