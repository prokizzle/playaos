import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listBudgetItemsMock = vi.fn();
const getBudgetItemByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listBudgetItems: listBudgetItemsMock,
    getBudgetItemById: getBudgetItemByIdMock,
  };
});

const { budgetRouter } = await import("../budget");
const { errorHandler } = await import("../../../middleware/error-handler");

budgetRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const ITEM_ID = "33333333-3333-4333-8333-333333333333";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

function budgetItemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ITEM_ID,
    orgId: ORG,
    category: "infrastructure",
    description: "Shade structure lumber",
    estimatedAmount: "500.00",
    actualAmount: null,
    vendorId: null,
    notes: null,
    year: 2026,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["budget:read"],
    plan: "free",
  });
});

describe("GET /budget/items", () => {
  it("lists budget items scoped to the key's org", async () => {
    listBudgetItemsMock.mockResolvedValueOnce([budgetItemRow()]);
    const res = await budgetRouter.request("/budget/items?category=infrastructure", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ id: string }> };
    expect(body.data[0].id).toBe(ITEM_ID);
    expect(listBudgetItemsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ category: "infrastructure", limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks budget:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await budgetRouter.request("/budget/items", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listBudgetItemsMock).not.toHaveBeenCalled();
  });
});

describe("GET /budget/items/:id", () => {
  it("returns a budget item", async () => {
    getBudgetItemByIdMock.mockResolvedValueOnce(budgetItemRow());
    const res = await budgetRouter.request(`/budget/items/${ITEM_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string };
    expect(body.id).toBe(ITEM_ID);
    expect(getBudgetItemByIdMock).toHaveBeenCalledWith(ITEM_ID, ORG);
  });

  it("returns 404 when the item isn't in the org", async () => {
    getBudgetItemByIdMock.mockResolvedValueOnce(undefined);
    const res = await budgetRouter.request(`/budget/items/${ITEM_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});
