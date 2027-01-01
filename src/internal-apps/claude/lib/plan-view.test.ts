import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChargeStatus } from "./charges";
import { describePlan } from "./plan-view";

const charge = (
  kind: "initial" | "upgrade",
  status: ChargeStatus,
  taskStatus: string | null,
) => ({
  kind,
  status,
  taskStatus,
  amountCents: 1100,
  coversFrom: "2027-01-05",
  coversUntil: "2027-02-01",
  createdAt: new Date("2027-01-05T12:00:00Z"),
});

describe("describePlan", () => {
  it("still says paid after a failed upgrade", () => {
    const view = describePlan(
      {
        status: "active",
        term: "monthly",
        charges: [
          charge("upgrade", "failed", null),
          charge("initial", "confirmed", "done"),
        ],
      },
      "2027-01-20",
    );
    assert.equal(view.payment.text, "Paid");
    assert.equal(view.period.text, "31 January");
    assert.equal(view.notice?.title, "Your upgrade did not go through");
  });

  it("tells a new member when access will probably start", () => {
    const view = describePlan(
      {
        status: "pending",
        term: "once",
        charges: [charge("initial", "submitted", null)],
      },
      "2027-01-05",
    );
    assert.match(view.notice?.text ?? "", /around 12 January/);
    assert.match(view.notice?.text ?? "", /ends on 31 January by itself/);
  });
});
