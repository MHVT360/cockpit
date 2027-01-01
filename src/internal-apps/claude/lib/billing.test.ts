import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  berlinToday,
  formatPeriod,
  nextBillingDay,
  ordinal,
  periodContaining,
  priceOn,
  priceStartOptions,
  prorate,
  quoteBooking,
  quoteUpgrade,
  scheduleBooking,
} from "./billing";
import { DEFAULT_SETTINGS } from "./settings";

const price = (
  effectiveFrom: string,
  standardCents = 1100,
  premiumCents = 5400,
) => ({ effectiveFrom, standardCents, premiumCents });

describe("billing periods", () => {
  it("finds the next billing day across months and years", () => {
    assert.equal(nextBillingDay("2027-01-15", 1), "2027-02-01");
    assert.equal(nextBillingDay("2027-01-15", 20), "2027-01-20");
    assert.equal(nextBillingDay("2027-12-31", 1), "2028-01-01");
    // The billing day itself already belongs to the new period.
    assert.equal(nextBillingDay("2027-01-20", 20), "2027-02-20");
  });

  it("covers a full month around any day", () => {
    assert.deepEqual(periodContaining("2027-01-15", 1), {
      start: "2027-01-01",
      end: "2027-02-01",
    });
    assert.deepEqual(periodContaining("2027-01-05", 20), {
      start: "2026-12-20",
      end: "2027-01-20",
    });
  });

  it("uses the Berlin calendar day", () => {
    assert.equal(berlinToday(new Date("2027-01-31T23:30:00Z")), "2027-02-01");
    assert.equal(berlinToday(new Date("2027-07-31T22:30:00Z")), "2027-08-01");
  });

  it("formats periods within and across months and years", () => {
    assert.equal(
      formatPeriod({ start: "2027-01-15", end: "2027-02-01" }),
      "15 to 31 January 2027",
    );
    assert.equal(
      formatPeriod({ start: "2027-01-20", end: "2027-02-20" }),
      "20 January to 19 February 2027",
    );
    assert.equal(
      formatPeriod({ start: "2026-12-20", end: "2027-01-20" }),
      "20 December 2026 to 19 January 2027",
    );
  });
});

describe("prorate", () => {
  const january = { start: "2027-01-01", end: "2027-02-01" };

  it("charges the remaining days including the first", () => {
    assert.equal(prorate(1100, "2027-01-15", january), 603);
    assert.equal(prorate(5400, "2027-01-15", january), 2961);
    assert.equal(prorate(1100, "2027-01-31", january), 35);
  });

  it("charges the full price for a full period", () => {
    assert.equal(prorate(1100, "2027-01-01", january), 1100);
  });

  it("matches the documented upgrade example", () => {
    // 43 € difference with 15 of 30 days left.
    const june = { start: "2027-06-01", end: "2027-07-01" };
    assert.equal(prorate(4300, "2027-06-16", june), 2150);
  });

  it("is not off by an hour when the clocks change", () => {
    const march = { start: "2027-03-01", end: "2027-04-01" };
    assert.equal(prorate(3100, "2027-03-28", march), 400);
  });
});

describe("scheduleBooking", () => {
  it("starts today and sets the deadlines for the next month", () => {
    assert.deepEqual(scheduleBooking("2027-01-15", DEFAULT_SETTINGS), {
      covers: { start: "2027-01-15", end: "2027-02-01" },
      period: { start: "2027-01-01", end: "2027-02-01" },
      startsLater: false,
      accessFrom: "2027-01-22",
      nextDebit: "2027-01-20",
      changeBy: "2027-01-18",
    });
  });

  it("starts with the next month once that month is being debited", () => {
    assert.equal(
      scheduleBooking("2027-01-19", DEFAULT_SETTINGS).startsLater,
      false,
    );
    assert.deepEqual(scheduleBooking("2027-01-20", DEFAULT_SETTINGS), {
      covers: { start: "2027-02-01", end: "2027-03-01" },
      period: { start: "2027-02-01", end: "2027-03-01" },
      startsLater: true,
      accessFrom: "2027-02-01",
      nextDebit: "2027-02-17",
      changeBy: "2027-02-15",
    });
  });

  it("expects access after the month has begun for very late bookings", () => {
    const accessFrom = (today: string) =>
      scheduleBooking(today, DEFAULT_SETTINGS).accessFrom;
    assert.equal(accessFrom("2027-01-25"), "2027-02-01");
    assert.equal(accessFrom("2027-01-26"), "2027-02-02");
    assert.equal(accessFrom("2027-01-31"), "2027-02-07");
  });
});

describe("prices over time", () => {
  it("uses the latest start that has passed", () => {
    const prices = [price("2027-04-01", 1300), price("2027-01-15")];
    assert.equal(priceOn(prices, "2027-03-31")?.standardCents, 1100);
    assert.equal(priceOn(prices, "2027-04-01")?.standardCents, 1300);
    assert.equal(priceOn(prices, "2027-01-14"), undefined);
  });

  it("lets the newest change win for the same date", () => {
    const prices = [price("2027-04-01", 1200), price("2027-04-01", 1300)];
    assert.equal(priceOn(prices, "2027-04-01")?.standardCents, 1200);
  });

  it("quotes the old price now and the new one from next month", () => {
    const quote = quoteBooking("2027-01-15", DEFAULT_SETTINGS, [
      price("2027-02-01", 1300, 6400),
      price("2027-01-01"),
    ]);
    assert.deepEqual(quote?.prices, {
      standard: { firstCents: 603, monthlyCents: 1300 },
      premium: { firstCents: 2961, monthlyCents: 6400 },
    });
  });

  it("quotes nothing before the first price applies", () => {
    assert.equal(quoteBooking("2027-01-15", DEFAULT_SETTINGS, []), null);
    assert.equal(
      quoteBooking("2027-01-15", DEFAULT_SETTINGS, [price("2027-02-01")]),
      null,
    );
  });

  it("offers only starts that leave members time to cancel", () => {
    assert.deepEqual(priceStartOptions("2027-02-22", DEFAULT_SETTINGS, true), [
      "2027-04-01",
      "2027-05-01",
      "2027-06-01",
    ]);
    assert.deepEqual(priceStartOptions("2027-01-18", DEFAULT_SETTINGS, true), [
      "2027-02-01",
      "2027-03-01",
      "2027-04-01",
    ]);
  });

  it("lets the very first price start today", () => {
    assert.deepEqual(priceStartOptions("2027-01-08", DEFAULT_SETTINGS, false), [
      "2027-01-08",
      "2027-02-01",
      "2027-03-01",
    ]);
  });
});

describe("ordinal", () => {
  it("names every kind of billing day", () => {
    assert.deepEqual(
      [1, 2, 3, 4, 11, 12, 13, 20, 21, 22, 23, 28].map(ordinal),
      "1st 2nd 3rd 4th 11th 12th 13th 20th 21st 22nd 23rd 28th".split(" "),
    );
  });
});

describe("quoteUpgrade", () => {
  const prices = [
    { effectiveFrom: "2027-01-01", standardCents: 1100, premiumCents: 5400 },
  ];
  const quote = (today: string, term: "monthly" | "once") =>
    quoteUpgrade(today, term, DEFAULT_SETTINGS, prices);

  it("charges the difference for the days left", () => {
    // 19 of 28 days are left from 10 February.
    const upgrade = quote("2027-02-10", "monthly");
    assert.equal(upgrade?.amountCents, 2918);
    assert.equal(upgrade?.monthlyCents, 5400);
    assert.equal(upgrade?.startsLater, false);
  });

  it("charges only the full difference close to the billing day", () => {
    const upgrade = quote("2027-02-20", "monthly");
    assert.equal(upgrade?.amountCents, 4300);
    assert.equal(upgrade?.isDifference, true);
    assert.deepEqual(upgrade?.covers, {
      start: "2027-03-01",
      end: "2027-04-01",
    });
  });

  it("charges the full price if Standard is not paid for that month", () => {
    const upgrade = quote("2027-02-20", "once");
    assert.equal(upgrade?.amountCents, 5400);
    assert.equal(upgrade?.isDifference, false);
  });

  it("offers nothing without a price", () => {
    assert.equal(
      quoteUpgrade("2027-02-10", "monthly", DEFAULT_SETTINGS, []),
      null,
    );
  });
});
