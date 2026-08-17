import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listInventoryItemsMock = vi.fn();
const getInventoryItemByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listInventoryItems: listInventoryItemsMock,
    getInventoryItemById: getInventoryItemByIdMock,
  };
});

const { inventoryRouter } = await import("../inventory");
const { errorHandler } = await import("../../../middleware/error-handler");

inventoryRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const ITEM_ID = "33333333-3333-4333-8333-333333333333";
const LOCATION_ID = "55555555-5555-4555-8555-555555555555";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

function inventoryItemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ITEM_ID,
    orgId: ORG,
    name: "Shade cloth",
    description: null,
    category: "infrastructure",
    quantityOnHand: 4,
    quantityNeeded: 0,
    unitCost: "25.00",
    purchaseUrl: null,
    notes: null,
    year: 2026,
    conditionStatus: "functional",
    packingPriority: 50,
    loadLast: false,
    usageCategory: "general",
    inventoryLocation: { id: LOCATION_ID, name: "Storage Unit A", slug: "storage-a" },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["inventory:read"],
    plan: "free",
  });
});

describe("GET /inventory/items", () => {
  it("lists inventory items scoped to the key's org", async () => {
    listInventoryItemsMock.mockResolvedValueOnce([inventoryItemRow()]);
    const res = await inventoryRouter.request("/inventory/items?category=infrastructure", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ id: string; location: { name: string } }> };
    expect(body.data[0].id).toBe(ITEM_ID);
    expect(body.data[0].location.name).toBe("Storage Unit A");
    expect(listInventoryItemsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ category: "infrastructure", limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks inventory:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await inventoryRouter.request("/inventory/items", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listInventoryItemsMock).not.toHaveBeenCalled();
  });
});

describe("GET /inventory/items/:id", () => {
  it("returns an inventory item", async () => {
    getInventoryItemByIdMock.mockResolvedValueOnce(inventoryItemRow());
    const res = await inventoryRouter.request(`/inventory/items/${ITEM_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string };
    expect(body.id).toBe(ITEM_ID);
    expect(getInventoryItemByIdMock).toHaveBeenCalledWith(ITEM_ID, ORG);
  });

  it("returns 404 when the item isn't in the org", async () => {
    getInventoryItemByIdMock.mockResolvedValueOnce(undefined);
    const res = await inventoryRouter.request(`/inventory/items/${ITEM_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});
