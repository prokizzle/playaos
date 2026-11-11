import { beforeEach, describe, expect, it, vi } from "vitest";

const results = vi.hoisted(() => ({ queue: [] as unknown[][] }));

/** Every select chain resolves, in call order, to the next queued row set. */
function chain(rows: unknown[]) {
  const terminal = { groupBy: () => Promise.resolve(rows) };
  const where = () => terminal;
  return { from: () => ({ where, innerJoin: () => ({ where }), leftJoin: () => ({ where }) }) };
}

vi.mock("../client", () => ({
  dbAdmin: { select: () => chain(results.queue.shift() ?? []) },
}));

import { combineCampYear } from "./camp-year-finance-summary";
import {
  emptyAnnualYearFinanceRollup,
  getAnnualYearFinanceRollups,
  getAnnualYearFinanceSummary,
} from "./finance-summary";

const ORG_ID = "org-1";

beforeEach(() => {
  results.queue = [];
});

describe("getAnnualYearFinanceRollups (playa-0i3qp.11.3.22)", () => {
  it("returns nothing for no years without querying", async () => {
    await expect(getAnnualYearFinanceRollups(ORG_ID, [])).resolves.toEqual([]);
  });

  it("maps each year's dues, budget, vendors and members, zero-filling a year with no rows", async () => {
    results.queue = [
      [{ year: 2026, revenue: "12000.50", paymentIds: ["p-1", "p-2", "p-3"] }],
      [{ year: 2026, totalBudgeted: "15000", totalSpent: "9000" }],
      [{ year: 2026, vendorIds: ["v-1", "v-2"], totalPaid: "3000", totalOutstanding: "500" }],
      [
        { year: 2026, value: 42 },
        { year: 2025, value: 7 },
      ],
    ];

    const [current, prior] = await getAnnualYearFinanceRollups(ORG_ID, [2026, 2025]);

    expect(current).toEqual({
      year: 2026,
      revenue: 12000.5,
      paymentCount: 3,
      budgetTotal: 15000,
      budgetSpent: 9000,
      vendorPaid: 3000,
      vendorOutstanding: 500,
      vendorCount: 2,
      memberCount: 42,
      vendorIds: ["v-1", "v-2"],
      paymentIds: ["p-1", "p-2", "p-3"],
    });
    expect(prior).toEqual({ ...emptyAnnualYearFinanceRollup(2025), memberCount: 7 });
  });

  it("drops the vendor and payment ids from the single-year API summary", async () => {
    results.queue = [
      [{ year: 2026, revenue: "10", paymentIds: ["p-1"] }],
      [],
      [{ year: 2026, vendorIds: ["v-1"], totalPaid: "0", totalOutstanding: "0" }],
      [],
    ];

    const summary = await getAnnualYearFinanceSummary(ORG_ID, 2026);

    const { vendorIds: _vendorIds, paymentIds: _paymentIds, ...empty } = emptyAnnualYearFinanceRollup(2026);
    expect(summary).toEqual({ ...empty, revenue: 10, paymentCount: 1, vendorCount: 1 });
    expect(summary).not.toHaveProperty("vendorIds");
    expect(summary).not.toHaveProperty("paymentIds");
  });
});

describe("combineCampYear", () => {
  const event = (eventId: string, revenue: number, vendorIds: string[] = [], paymentIds = [`p-${eventId}`]) => ({
    eventId,
    revenue,
    paymentCount: paymentIds.length,
    paymentIds,
    budgetTotal: 100,
    budgetSpent: 10,
    vendorPaid: 5,
    vendorOutstanding: 1,
    vendorIds,
  });

  it("adds each same-year event once to the annual rows and counts a shared vendor once", () => {
    const annual = {
      ...emptyAnnualYearFinanceRollup(2038),
      revenue: 100,
      paymentCount: 1,
      memberCount: 9,
      vendorIds: ["v-1"],
      paymentIds: ["p-annual"],
    };

    const summary = combineCampYear(annual, [event("ev-a", 300, ["v-1", "v-2"]), event("ev-b", 50, ["v-2"])], []);

    expect(summary).toMatchObject({
      year: 2038,
      revenue: 450,
      paymentCount: 3,
      budgetTotal: 200,
      budgetSpent: 20,
      vendorPaid: 10,
      vendorOutstanding: 2,
      vendorCount: 2,
      memberCount: 9,
      eventIds: ["ev-a", "ev-b"],
    });
  });

  it("counts a payment shared by annual and event lines once", () => {
    const annual = { ...emptyAnnualYearFinanceRollup(2038), paymentCount: 1, paymentIds: ["p-1"] };

    const summary = combineCampYear(
      annual,
      [event("ev-a", 300, [], ["p-1"]), event("ev-b", 50, [], ["p-1", "p-2"])],
      [],
    );

    expect(summary.paymentCount).toBe(2);
  });

  it("passes the events without a year through for the page note", () => {
    const unplaced = [{ id: "ev-x", name: "Undated" }];

    expect(combineCampYear(emptyAnnualYearFinanceRollup(2038), [], unplaced).eventsWithoutYear).toBe(unplaced);
  });
});
