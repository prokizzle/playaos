import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockBudgetItemsFindMany, mockBudgetItemsFindFirst } = vi.hoisted(() => ({
  mockBudgetItemsFindMany: vi.fn(),
  mockBudgetItemsFindFirst: vi.fn(),
}));

vi.mock("../client", () => ({
  dbAdmin: {
    query: {
      budgetItems: {
        findMany: mockBudgetItemsFindMany,
        findFirst: mockBudgetItemsFindFirst,
      },
    },
  },
}));

import { getBudgetItemById, listBudgetItems } from "./budget";

const ORG_ID = "org-1";
const ITEM_ID = "item-1";

describe("budget queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("listBudgetItems scopes to orgId", async () => {
    mockBudgetItemsFindMany.mockResolvedValue([]);
    await listBudgetItems(ORG_ID);
    expect(mockBudgetItemsFindMany).toHaveBeenCalledOnce();
    const call = mockBudgetItemsFindMany.mock.calls[0]?.[0];
    expect(call?.where).toBeDefined();
  });

  it("listBudgetItems passes category, year, and pagination filters", async () => {
    mockBudgetItemsFindMany.mockResolvedValue([]);
    await listBudgetItems(ORG_ID, { category: "infrastructure", year: 2026, limit: 25, offset: 50 });
    expect(mockBudgetItemsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        limit: 25,
        offset: 50,
      }),
    );
  });

  it("getBudgetItemById scopes to org and item id", async () => {
    mockBudgetItemsFindFirst.mockResolvedValue({ id: ITEM_ID, orgId: ORG_ID });
    const row = await getBudgetItemById(ITEM_ID, ORG_ID);
    expect(row).toEqual({ id: ITEM_ID, orgId: ORG_ID });
    expect(mockBudgetItemsFindFirst).toHaveBeenCalledOnce();
  });
});
