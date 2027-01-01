import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ChargeStatus, nextChargeStatus } from "./charges";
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

describe("isRejected", () => {
  it("only trusts a clear refusal", () => {
    assert.equal(isRejected({ code: 422 }), true);
    assert.equal(isRejected({ code: 500 }), false);
    assert.equal(isRejected({ code: 429 }), false);
    assert.equal(isRejected({ code: "ETIMEDOUT" }), false);
    assert.equal(isRejected(new Error("no answer")), false);
  });
});
