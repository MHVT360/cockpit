import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChargeStatus } from "./charges";
import { upgradeBlocker } from "./eligibility";
import {
  canKeepPlan,
  changeDay,
  nextRenewal,
  type PlanCharge,
  type PlanState,
  quoteRetry,
  renewalPrice,
  seatAtRenewal,
  settlePlan,
} from "./plan-state";
import { DEFAULT_SETTINGS } from "./settings";

const charge = (
  status: ChargeStatus,
  overrides: Partial<PlanCharge> = {},
): PlanCharge => ({
  id: "initial",
  kind: "initial",
  tier: "standard",
  status,
  coversFrom: "2027-01-05",
  coversUntil: "2027-02-01",
  isDifference: false,
  provided: false,
  hasRefund: false,
  ...overrides,
});
const february = { coversFrom: "2027-02-01", coversUntil: "2027-03-01" };
const renewal = (status: ChargeStatus, overrides: Partial<PlanCharge> = {}) =>
  charge(status, { id: "renewal", kind: "renewal", ...february, ...overrides });
const upgrade = (status: ChargeStatus, overrides: Partial<PlanCharge> = {}) =>
  charge(status, {
    id: "upgrade",
    kind: "upgrade",
    tier: "premium",
    isDifference: true,
    ...february,
    ...overrides,
  });
const used = charge("paid_out", { provided: true });

const plan = (overrides: Partial<PlanState> = {}): PlanState => ({
  status: "active",
  tier: "standard",
  seat: "standard",
  term: "monthly",
  endsOn: null,
  endReason: null,
  nextTier: null,
  changeOn: null,
  charges: [used],
  tasks: [],
  ...overrides,
});
const fresh = (charges: PlanCharge[], overrides: Partial<PlanState> = {}) =>
  plan({ status: "pending", seat: null, charges, ...overrides });
const kinds = (items: { kind: string }[]) => items.map((item) => item.kind);

describe("a first payment", () => {
  it("buys no seat before it is confirmed", () => {
    const changes = settlePlan(fresh([charge("submitted")]), "2027-01-08");
    assert.equal(changes.status, "pending");
    assert.deepEqual(changes.newTasks, []);
  });

  it("asks for a seat once it is confirmed", () => {
    const changes = settlePlan(fresh([charge("confirmed")]), "2027-01-12");
    assert.equal(changes.status, "setup");
    assert.deepEqual(changes.newTasks, [
      { chargeId: "initial", kind: "new_seat", dueOn: "2027-01-12" },
    ]);
  });

  it("waits for the first paid day of a late booking", () => {
    const changes = settlePlan(
      fresh([charge("confirmed", february)]),
      "2027-01-28",
    );
    assert.equal(changes.newTasks[0].dueOn, "2027-02-01");
    assert.equal(changes.chargeEmails[0].sendOn, "2027-02-01");
  });

  it("ends the plan and drops the task when it fails", () => {
    const changes = settlePlan(
      fresh([charge("failed")], {
        status: "setup",
        tasks: [
          { id: "t", chargeId: "initial", kind: "new_seat", status: "open" },
        ],
      }),
      "2027-01-12",
    );
    assert.equal(changes.status, "ended");
    assert.equal(changes.endReason, "payment_failed");
    assert.deepEqual(changes.cancelTaskIds, ["t"]);
    assert.deepEqual(kinds(changes.chargeEmails), ["payment_failed"]);
    assert.deepEqual(changes.newTasks, []);
  });

  it("is paid back when the seat was never set up in time", () => {
    const changes = settlePlan(
      fresh([charge("confirmed")], { status: "setup", term: "once" }),
      "2027-02-01",
    );
    assert.equal(changes.status, "ended");
    assert.equal(changes.endReason, "never_set_up");
    assert.deepEqual(changes.refunds, [
      { chargeId: "initial", reason: "no_access" },
    ]);
  });

  it("lets a confirmed second month go on without the first", () => {
    const changes = settlePlan(
      fresh([charge("failed"), renewal("confirmed")]),
      "2027-01-27",
    );
    assert.equal(changes.status, "setup");
    assert.deepEqual(changes.newTasks, [
      { chargeId: "renewal", kind: "new_seat", dueOn: "2027-02-01" },
    ]);
  });
});

describe("the billing day", () => {
  it("goes on when the next month is paid", () => {
    const changes = settlePlan(
      plan({ charges: [used, renewal("confirmed")] }),
      "2027-02-01",
    );
    assert.equal(changes.status, "active");
    assert.deepEqual(changes.providedChargeIds, ["renewal"]);
    assert.deepEqual(changes.newTasks, []);
  });

  it("ends a plan whose debit failed, but not a day earlier", () => {
    const failed = plan({ charges: [used, renewal("failed")] });
    assert.equal(settlePlan(failed, "2027-01-31").status, "active");
    const changes = settlePlan(failed, "2027-02-01");
    assert.equal(changes.status, "ended");
    assert.equal(changes.endReason, "payment_failed");
    assert.deepEqual(kinds(changes.newTasks), ["remove"]);
    assert.equal(changes.planEmail, "plan_ended");
    assert.deepEqual(kinds(changes.chargeEmails), ["payment_failed"]);
  });

  it("pauses a plan until the bank confirms, then starts it again", () => {
    const paused = settlePlan(
      plan({ charges: [used, renewal("submitted")] }),
      "2027-02-01",
    );
    assert.equal(paused.status, "pending");
    assert.equal(paused.planEmail, "paused");
    assert.deepEqual(kinds(paused.newTasks), ["remove"]);

    const back = settlePlan(
      plan({
        status: "pending",
        charges: [used, renewal("confirmed")],
        tasks: [{ id: "t", chargeId: null, kind: "remove", status: "open" }],
      }),
      "2027-02-02",
    );
    assert.equal(back.status, "setup");
    assert.deepEqual(back.cancelTaskIds, ["t"]);
    assert.deepEqual(back.newTasks, [
      { chargeId: "renewal", kind: "new_seat", dueOn: "2027-02-02" },
    ]);
  });

  it("ends a plan for one period by itself", () => {
    const changes = settlePlan(plan({ term: "once" }), "2027-02-01");
    assert.equal(changes.endReason, "one_month");
    assert.deepEqual(kinds(changes.newTasks), ["remove"]);
  });

  it("moves a downgraded plan to Standard", () => {
    const changes = settlePlan(
      plan({
        tier: "premium",
        seat: "premium",
        nextTier: "standard",
        changeOn: "2027-02-01",
        charges: [
          charge("paid_out", { tier: "premium", provided: true }),
          renewal("confirmed"),
        ],
      }),
      "2027-02-01",
    );
    assert.equal(changes.tier, "standard");
    assert.equal(changes.nextTier, null);
    assert.deepEqual(kinds(changes.newTasks), ["downgrade"]);
  });

  it("changes nothing when it runs again", () => {
    const changes = settlePlan(
      plan({
        status: "ended",
        endReason: "payment_failed",
        charges: [used, renewal("failed")],
        tasks: [{ id: "t", chargeId: null, kind: "remove", status: "open" }],
      }),
      "2027-02-02",
    );
    assert.deepEqual(changes.newTasks, []);
    assert.deepEqual(changes.cancelTaskIds, []);
    assert.equal(changes.planEmail, null);
  });
});

describe("a late upgrade", () => {
  const late = (
    base: ChargeStatus,
    extra: ChargeStatus,
    today = "2027-01-29",
  ) =>
    settlePlan(plan({ charges: [used, renewal(base), upgrade(extra)] }), today);

  it("needs both payments", () => {
    assert.deepEqual(late("submitted", "confirmed").newTasks, []);
    assert.deepEqual(late("confirmed", "submitted").newTasks, []);
    assert.deepEqual(late("confirmed", "confirmed").newTasks, [
      { chargeId: "upgrade", kind: "upgrade", dueOn: "2027-02-01" },
    ]);
  });

  it("keeps Standard when only the difference fails", () => {
    const changes = late("confirmed", "failed", "2027-02-01");
    assert.equal(changes.status, "active");
    assert.equal(changes.tier, "standard");
    assert.deepEqual(changes.newTasks, []);
  });

  it("pays the difference back when the plan below it is not paid", () => {
    assert.deepEqual(late("failed", "confirmed").refunds, []);
    const changes = late("failed", "confirmed", "2027-02-01");
    assert.equal(changes.status, "ended");
    assert.deepEqual(changes.refunds, [
      { chargeId: "upgrade", reason: "plan_below_not_paid" },
    ]);
    assert.deepEqual(kinds(changes.newTasks), ["remove"]);
  });

  it("still gives Premium when only the next month paid for it", () => {
    const changes = settlePlan(
      plan({
        charges: [
          used,
          upgrade("failed", {
            coversFrom: "2027-01-18",
            coversUntil: "2027-02-01",
          }),
          renewal("confirmed", { tier: "premium" }),
        ],
      }),
      "2027-02-01",
    );
    assert.deepEqual(changes.newTasks, [
      { chargeId: "renewal", kind: "upgrade", dueOn: "2027-02-01" },
    ]);
  });
});

describe("a payment returned after use", () => {
  it("lets the month go on, tells the admins and does not renew", () => {
    const changes = settlePlan(
      plan({ charges: [charge("charged_back", { provided: true })] }),
      "2027-01-20",
    );
    assert.equal(changes.status, "active");
    assert.equal(changes.endsOn, "2027-02-01");
    assert.equal(changes.endReason, "payment_returned");
    assert.deepEqual(kinds(changes.chargeEmails), [
      "payment_failed",
      "payment_returned",
    ]);
    assert.deepEqual(changes.newTasks, []);
  });
});

describe("the next debit", () => {
  const billingDay = 1;
  it("covers the month after the paid one", () => {
    assert.deepEqual(nextRenewal(plan(), billingDay), {
      covers: { start: "2027-02-01", end: "2027-03-01" },
      tier: "standard",
    });
  });
  it("is for Premium after an upgrade, and for Standard after a downgrade", () => {
    const upgraded = plan({
      charges: [
        used,
        upgrade("submitted", {
          coversFrom: "2027-01-18",
          coversUntil: "2027-02-01",
        }),
      ],
    });
    assert.equal(nextRenewal(upgraded, billingDay)?.tier, "premium");
    assert.equal(
      nextRenewal(
        { ...upgraded, nextTier: "standard", changeOn: "2027-02-01" },
        billingDay,
      )?.tier,
      "standard",
    );
  });
  it("does not come after the end", () => {
    assert.equal(nextRenewal(plan({ term: "once" }), billingDay), null);
    assert.equal(nextRenewal(plan({ endsOn: "2027-02-01" }), billingDay), null);
    assert.ok(nextRenewal(plan({ endsOn: "2027-03-01" }), billingDay));
  });
  it("is smaller when the billing day moved", () => {
    const next = nextRenewal(plan(), 15);
    assert.deepEqual(next?.covers, { start: "2027-02-01", end: "2027-02-15" });
    const prices = [
      { effectiveFrom: "2027-01-01", standardCents: 1100, premiumCents: 5400 },
    ];
    // 14 of the 31 days from 15 January.
    assert.equal(next && renewalPrice(next, 15, prices), 497);
  });
});

describe("cancelling", () => {
  const s = DEFAULT_SETTINGS;
  it("applies from the next billing day until the deadline", () => {
    assert.equal(changeDay(plan(), s, "2027-01-18"), "2027-02-01");
    assert.equal(changeDay(plan(), s, "2027-01-19"), "2027-03-01");
  });
  it("counts from the month that is already being debited", () => {
    assert.equal(
      changeDay(
        plan({ charges: [used, renewal("submitted")] }),
        s,
        "2027-01-25",
      ),
      "2027-03-01",
    );
  });
  it("gives people who booked after the deadline until the debit", () => {
    const booked = plan({
      charges: [charge("submitted", { coversFrom: "2027-01-19" })],
    });
    assert.equal(changeDay(booked, s, "2027-01-19"), "2027-02-01");
    assert.equal(changeDay(booked, s, "2027-01-20"), "2027-03-01");
  });
  it("can be taken back until the deadline, and only by choice", () => {
    const ending = plan({ endsOn: "2027-02-01", endReason: "cancelled" });
    assert.equal(canKeepPlan(ending, s, "2027-01-18"), true);
    assert.equal(canKeepPlan(ending, s, "2027-01-19"), false);
    assert.equal(
      canKeepPlan({ ...ending, endReason: "left_start" }, s, "2027-01-10"),
      false,
    );
  });
});

describe("a second try", () => {
  const prices = [
    { effectiveFrom: "2027-01-01", standardCents: 1100, premiumCents: 5400 },
  ];
  const settings = { ...DEFAULT_SETTINGS, failedDebitFeeCents: 500 };
  it("adds the fee and is possible until the billing day", () => {
    const failed = plan({ charges: [used, renewal("failed")] });
    assert.equal(
      quoteRetry(failed, settings, prices, "2027-01-28")?.amountCents,
      1600,
    );
    assert.equal(quoteRetry(failed, settings, prices, "2027-02-01"), null);
    const again = plan({
      charges: [
        used,
        renewal("failed"),
        renewal("submitted", { id: "second" }),
      ],
    });
    assert.equal(quoteRetry(again, settings, prices, "2027-01-28"), null);
  });
});

describe("seats START pays for next month", () => {
  const at = (overrides: Partial<PlanState>) =>
    seatAtRenewal(plan(overrides), "2027-02-01");
  it("keeps only confirmed ones", () => {
    assert.deepEqual(at({ charges: [used, renewal("confirmed")] }), {
      tier: "standard",
      reason: null,
    });
    assert.equal(
      at({ charges: [used, renewal("submitted")] }).reason,
      "not_confirmed",
    );
    assert.equal(
      at({ charges: [used, renewal("failed")] }).reason,
      "payment_failed",
    );
    assert.equal(
      at({ endsOn: "2027-02-01", endReason: "cancelled" }).reason,
      "cancelled",
    );
    assert.equal(at({ term: "once" }).reason, "one_month");
  });
  it("counts an upgrade only after the renewal", () => {
    assert.deepEqual(
      at({ charges: [used, renewal("confirmed"), upgrade("confirmed")] }),
      { tier: "standard", reason: null },
    );
  });
  it("lowers a downgraded seat", () => {
    assert.deepEqual(
      at({
        tier: "premium",
        seat: "premium",
        charges: [used, renewal("confirmed")],
      }),
      { tier: "standard", reason: "downgraded" },
    );
  });
});

describe("upgradeBlocker", () => {
  const member = {
    status: "member",
    legalMembershipState: "active_member",
    gocardlessMandateId: "MD",
  } as const;
  const blocker = (
    overrides: Partial<PlanState>,
    today = "2027-01-10",
    startsOn = today,
  ) => upgradeBlocker(member, plan(overrides), today, startsOn);
  it("allows another upgrade after one for a single month", () => {
    const january = upgrade("paid_out", {
      coversFrom: "2027-01-08",
      coversUntil: "2027-02-01",
      provided: true,
    });
    const charges = [used, january, renewal("confirmed")];
    assert.equal(blocker({ charges }), "upgrade_running");
    assert.equal(blocker({ charges }, "2027-02-03"), null);
  });
  it("needs a plan that goes on", () => {
    const late = ["2027-01-25", "2027-02-01"] as const;
    assert.equal(blocker({ endsOn: "2027-02-01" }, ...late), "ending");
    assert.equal(
      blocker({ charges: [used, renewal("failed")] }, ...late),
      "renewal_failed",
    );
    assert.equal(blocker({}, ...late), null);
  });
});
