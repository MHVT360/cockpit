import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_ASSUMPTIONS, debitFeeEur, seatCostCents } from "./costs";
import { bookingBlocker } from "./eligibility";
import { decimalInput, formatEuro, parseEuro } from "./money";
import { assumptionInputs, priceFormSchema } from "./prices";
import { DEFAULT_SETTINGS, settingsFormSchema } from "./settings";

const form = (overrides: object = {}) => ({
  standard: "11,00",
  premium: "54,00",
  effectiveFrom: "2027-02-01",
  assumptions: assumptionInputs(DEFAULT_ASSUMPTIONS),
  ...overrides,
});
const errorPaths = (value: unknown) =>
  priceFormSchema.safeParse(value).error?.issues.map((i) => i.path.join("."));

describe("money", () => {
  it("reads German and English amounts without rounding errors", () => {
    assert.equal(parseEuro("11,00"), 1100);
    assert.equal(parseEuro(" 19.99 "), 1999);
    assert.equal(parseEuro("1,1"), 110);
    for (const text of ["", "-1", "1,234", "1.000,00", "abc", "1e3"])
      assert.equal(parseEuro(text), null, text);
  });

  it("writes amounts back in a form it can read", () => {
    assert.equal(parseEuro(decimalInput(1234.5, 2)), 123450);
    assert.equal(formatEuro(603).replace(/\s/g, " "), "6,03 €");
  });
});

describe("seat costs", () => {
  it("caps the GoCardless fee at one euro", () => {
    assert.equal(debitFeeEur(1100).toFixed(2), "0.31");
    assert.equal(debitFeeEur(5400).toFixed(2), "0.74");
    assert.equal(debitFeeEur(20_000), 1);
  });

  it("adds up the documented assumptions", () => {
    // 8 $ / 1.069 with all surcharges is 10.49 €, plus 0.49 € for debits.
    assert.equal(seatCostCents("standard", 1100, DEFAULT_ASSUMPTIONS), 1098);
    assert.equal(seatCostCents("premium", 5400, DEFAULT_ASSUMPTIONS), 5346);
  });
});

describe("price form", () => {
  it("accepts prices that cover the cost", () => {
    assert.equal(priceFormSchema.safeParse(form()).success, true);
  });

  it("rejects each price below cost, down to one cent", () => {
    assert.deepEqual(errorPaths(form({ standard: "10,97" })), ["standard"]);
    assert.equal(errorPaths(form({ standard: "10,98" })), undefined);
    assert.deepEqual(errorPaths(form({ standard: "5", premium: "50" })), [
      "standard",
      "premium",
    ]);
  });

  it("rejects missing and impossible assumptions", () => {
    const assumptions = assumptionInputs(DEFAULT_ASSUMPTIONS);
    assert.deepEqual(
      errorPaths(form({ assumptions: { ...assumptions, usdPerEur: "0" } })),
      ["assumptions.usdPerEur"],
    );
    assert.deepEqual(
      errorPaths(form({ assumptions: { ...assumptions, vatPct: "" } })),
      ["assumptions.vatPct"],
    );
  });
});

describe("settings form", () => {
  const values = {
    billingDay: String(DEFAULT_SETTINGS.billingDay),
    changeCutoffDays: String(DEFAULT_SETTINGS.changeCutoffDays),
    debitLeadDays: String(DEFAULT_SETTINGS.debitLeadDays),
    failedDebitFee: "0",
    noticeDays: String(DEFAULT_SETTINGS.noticeDays),
    reviewDays: String(DEFAULT_SETTINGS.reviewDays),
    keepAfterLeaving: false,
    debitsEnabled: false,
    openToMembers: false,
  };
  const ok = (overrides: object) =>
    settingsFormSchema.safeParse({ ...values, ...overrides }).success;

  it("accepts the defaults", () => assert.equal(ok({}), true));

  it("rejects days that some months do not have", () => {
    assert.equal(ok({ billingDay: "28" }), true);
    assert.equal(ok({ billingDay: "29" }), false);
    assert.equal(ok({ billingDay: "0" }), false);
  });

  it("never debits before the cancellation deadline", () => {
    assert.equal(ok({ changeCutoffDays: "12" }), true);
    assert.equal(ok({ changeCutoffDays: "11" }), false);
  });

  it("tells members before the deadline and admins after the debit", () => {
    assert.equal(ok({ noticeDays: "13" }), false);
    assert.equal(ok({ reviewDays: "13" }), false);
  });
});

describe("bookingBlocker", () => {
  const member = {
    status: "member",
    legalMembershipState: "active_member",
    gocardlessMandateId: "MD123",
  } as const;

  it("allows members and Supporting Alumni with a mandate", () => {
    assert.equal(bookingBlocker(member), null);
    assert.equal(
      bookingBlocker({ ...member, status: "supporting_alumni" }),
      null,
    );
  });

  it("explains what is missing", () => {
    assert.equal(
      bookingBlocker({ ...member, gocardlessMandateId: null }),
      "no_mandate",
    );
    for (const status of ["onboarding", "alumni", "cancelled"] as const)
      assert.equal(bookingBlocker({ ...member, status }), "not_a_member");
    assert.equal(
      bookingBlocker({ ...member, legalMembershipState: "not_member" }),
      "not_a_member",
    );
  });
});
