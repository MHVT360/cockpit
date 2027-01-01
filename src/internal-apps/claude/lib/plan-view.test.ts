import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChargeStatus } from "./charges";
import { describePlan, type PlanForView } from "./plan-view";
import { DEFAULT_SETTINGS } from "./settings";

type Charge = PlanForView["charges"][number];
const charge = (
  kind: Charge["kind"],
  status: ChargeStatus,
  overrides: Partial<Charge> = {},
): Charge => ({
  id: kind,
  kind,
  status,
  tier: kind === "upgrade" ? "premium" : "standard",
  isDifference: kind === "upgrade",
  provided: false,
  hasRefund: false,
  amountCents: 1100,
  coversFrom: "2027-01-05",
  coversUntil: "2027-02-01",
  createdAt: new Date("2027-01-05T12:00:00Z"),
  ...overrides,
});
const used = charge("initial", "confirmed", { provided: true });
const february = { coversFrom: "2027-02-01", coversUntil: "2027-03-01" };

const view = (
  overrides: Partial<PlanForView>,
  today: string,
  hasMandate = true,
) =>
  describePlan(
    {
      status: "active",
      tier: "standard",
      seat: "standard",
      term: "monthly",
      endsOn: null,
      endReason: null,
      nextTier: null,
      changeOn: null,
      activatedAt: new Date("2027-01-12T12:00:00Z"),
      charges: [used],
      tasks: [],
      ...overrides,
    },
    {
      today,
      hasMandate,
      settings: DEFAULT_SETTINGS,
      prices: [
        {
          effectiveFrom: "2027-01-01",
          standardCents: 1100,
          premiumCents: 5400,
        },
      ],
    },
  );

describe("describePlan", () => {
  it("still says paid after a failed upgrade", () => {
    const shown = view(
      { charges: [charge("upgrade", "failed"), used] },
      "2027-01-20",
    );
    assert.equal(shown.payment.text, "Paid");
    assert.equal(shown.period.text, "31 January");
    assert.equal(shown.notice?.title, "Your upgrade did not go through");
  });

  it("tells a new member when access will probably start", () => {
    const shown = view(
      {
        status: "pending",
        term: "once",
        activatedAt: null,
        charges: [charge("initial", "submitted")],
      },
      "2027-01-05",
    );
    assert.match(shown.notice?.text ?? "", /around 12 January/);
    assert.match(shown.notice?.text ?? "", /ends on 31 January by itself/);
    assert.equal(shown.nextDebit, "None");
  });

  it("names the next debit", () => {
    assert.match(view({}, "2027-01-15").nextDebit, /^11,00\s€ on 20 January$/);
  });

  it("offers a second try for a failed month", () => {
    const shown = view(
      { charges: [charge("renewal", "failed", february), used] },
      "2027-01-28",
    );
    assert.equal(shown.notice?.action, "retry");
    assert.equal(shown.payment.text, "Not paid (from 1 February)");
    assert.equal(shown.nextDebit, "None");
  });

  it("lets a member keep a cancelled plan only until the deadline", () => {
    const ending = { endsOn: "2027-02-01", endReason: "cancelled" } as const;
    assert.equal(view(ending, "2027-01-18").notice?.action, "keep");
    const late = view(ending, "2027-01-19").notice;
    assert.equal(late?.action, undefined);
    assert.equal(late?.title, "Your plan ends on 31 January");
  });

  it("says why access is paused", () => {
    const shown = view(
      {
        status: "pending",
        charges: [charge("renewal", "submitted", february), used],
      },
      "2027-02-01",
    );
    assert.equal(shown.access.text, "Paused");
    assert.equal(shown.notice?.title, "Your access is paused");
  });

  it("asks for a new direct debit", () => {
    assert.equal(view({}, "2027-01-15", false).notice?.action, "mandate");
  });
});
