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

const resolveScopeMock = vi.fn();

vi.mock("../../../lib/event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/event-scope")>()),
  resolveOptionalEventIdentity: resolveScopeMock,
}));

const { budgetRouter } = await import("../budget");
const { errorHandler } = await import("../../../middleware/error-handler");
const { EventRequiredError } = await import("../../../lib/errors");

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
  resolveScopeMock.mockReset();
  resolveScopeMock.mockImplementation(async (_orgId: string, params: { year?: number; eventId?: string }) =>
    params.eventId ? { eventId: params.eventId } : params.year === undefined ? {} : { year: params.year },
  );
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

describe("GET /budget/items scope (ADR-132)", () => {
  const SCOPE_EVENT_ID = "55555555-5555-4555-8555-555555555555";

  it("reads the year's only event when the year resolves to one", async () => {
    resolveScopeMock.mockResolvedValueOnce({ eventId: SCOPE_EVENT_ID, year: 2026 });
    listBudgetItemsMock.mockResolvedValueOnce([]);
    const res = await budgetRouter.request("/budget/items?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(resolveScopeMock).toHaveBeenCalledWith(ORG, { year: 2026, eventId: undefined });
    expect(listBudgetItemsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ eventId: SCOPE_EVENT_ID }));
  });

  it("reads the annual rows when the year has no event", async () => {
    resolveScopeMock.mockResolvedValueOnce({ year: 2026 });
    listBudgetItemsMock.mockResolvedValueOnce([]);
    const res = await budgetRouter.request("/budget/items?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const filters = listBudgetItemsMock.mock.calls[0]?.[1] as { year?: number; eventId?: string };
    expect(filters.year).toBe(2026);
    expect(filters.eventId).toBeUndefined();
  });

  it("returns 409 EVENT_REQUIRED when the year matches several events", async () => {
    resolveScopeMock.mockRejectedValueOnce(new EventRequiredError(2026, []));
    const res = await budgetRouter.request("/budget/items?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("EVENT_REQUIRED");
    expect(listBudgetItemsMock).not.toHaveBeenCalled();
  });

  it("returns 400 for a year outside the accepted range", async () => {
    const res = await budgetRouter.request("/budget/items?year=1", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(listBudgetItemsMock).not.toHaveBeenCalled();
  });
});
