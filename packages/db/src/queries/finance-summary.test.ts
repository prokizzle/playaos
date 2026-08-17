import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDuesSelect, mockBudgetSelect, mockVendorSelect, mockMemberCountSelect } = vi.hoisted(() => ({
  mockDuesSelect: vi.fn(),
  mockBudgetSelect: vi.fn(),
  mockVendorSelect: vi.fn(),
  mockMemberCountSelect: vi.fn(),
}));

function chainSelect(resolver: () => Promise<unknown>) {
  const where = () => Promise.resolve(resolver());
  return {
    from: () => ({
      where,
      leftJoin: () => ({ where }),
    }),
  };
}

let selectCall = 0;

vi.mock("../client", () => ({
  dbAdmin: {
    select: () => {
      selectCall += 1;
      if (selectCall === 1) return chainSelect(mockDuesSelect);
      if (selectCall === 2) return chainSelect(mockBudgetSelect);
      if (selectCall === 3) return chainSelect(mockVendorSelect);
      return chainSelect(mockMemberCountSelect);
    },
  },
}));

import { getYearFinanceSummary } from "./finance-summary";

const ORG_ID = "org-1";
const YEAR = 2026;

describe("getYearFinanceSummary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectCall = 0;
    mockDuesSelect.mockResolvedValue([
      { totalCollected: "8000", paymentCount: 30 },
      { totalCollected: "4000", paymentCount: 10 },
    ]);
    mockBudgetSelect.mockResolvedValue([{ totalBudgeted: "15000", totalSpent: "9000" }]);
    mockVendorSelect.mockResolvedValue([{ vendorCount: 6, totalPaid: "3000", totalOutstanding: "500" }]);
    mockMemberCountSelect.mockResolvedValue([{ value: 42 }]);
  });

  it("aggregates dues revenue and payment counts across rows", async () => {
    const summary = await getYearFinanceSummary(ORG_ID, YEAR);

    expect(summary).toEqual({
      year: YEAR,
      revenue: 12000,
      paymentCount: 40,
      budgetTotal: 15000,
      budgetSpent: 9000,
      vendorPaid: 3000,
      vendorOutstanding: 500,
      vendorCount: 6,
      memberCount: 42,
    });
  });

  it("defaults missing aggregates to zero", async () => {
    selectCall = 0;
    mockDuesSelect.mockResolvedValue([]);
    mockBudgetSelect.mockResolvedValue([{}]);
    mockVendorSelect.mockResolvedValue([{}]);
    mockMemberCountSelect.mockResolvedValue([]);

    const summary = await getYearFinanceSummary(ORG_ID, YEAR);

    expect(summary).toEqual({
      year: YEAR,
      revenue: 0,
      paymentCount: 0,
      budgetTotal: 0,
      budgetSpent: 0,
      vendorPaid: 0,
      vendorOutstanding: 0,
      vendorCount: 0,
      memberCount: 0,
    });
  });
});
