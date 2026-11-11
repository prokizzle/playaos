import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listMenuItemsMock = vi.fn();
const getMenuItemByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listMenuItems: listMenuItemsMock,
    getMenuItemById: getMenuItemByIdMock,
  };
});

const resolveScopeMock = vi.fn();

vi.mock("../../../lib/event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/event-scope")>()),
  resolveOptionalEventIdentity: resolveScopeMock,
}));

const { kitchenRouter } = await import("../kitchen");
const { errorHandler } = await import("../../../middleware/error-handler");
const { EventRequiredError } = await import("../../../lib/errors");

kitchenRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT_ID = "44444444-4444-4444-8444-444444444444";
const ITEM_ID = "33333333-3333-4333-8333-333333333333";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

function menuItemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ITEM_ID,
    orgId: ORG,
    eventId: null,
    year: 2026,
    date: "2026-08-25",
    mealType: "dinner",
    name: "Taco night",
    description: null,
    isVegan: false,
    isVegetarian: true,
    isGlutenFree: false,
    isActive: true,
    perCapitaQuantity: null,
    stationAssignment: null,
    leadAssignment: null,
    prepNotes: null,
    menuIngredients: [],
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
    scopes: ["kitchen:read"],
    plan: "free",
  });
});

describe("GET /kitchen/menu-items", () => {
  it("lists menu items scoped to the key's org", async () => {
    listMenuItemsMock.mockResolvedValueOnce([menuItemRow()]);
    const res = await kitchenRouter.request("/kitchen/menu-items?mealType=dinner", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ id: string }> };
    expect(body.data[0].id).toBe(ITEM_ID);
    expect(listMenuItemsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ mealType: "dinner", limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks kitchen:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await kitchenRouter.request("/kitchen/menu-items", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listMenuItemsMock).not.toHaveBeenCalled();
  });

  it("serializes event menu items without inventing an annual year", async () => {
    listMenuItemsMock.mockResolvedValueOnce([menuItemRow({ eventId: EVENT_ID, year: null })]);
    const res = await kitchenRouter.request(`/kitchen/menu-items?eventId=${EVENT_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ eventId: string | null; year: number | null }> };
    expect(body.data[0]).toMatchObject({ eventId: EVENT_ID, year: null });
    expect(listMenuItemsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ eventId: EVENT_ID }));
  });
});

describe("GET /kitchen/menu-items/:id", () => {
  it("returns a menu item with ingredients", async () => {
    getMenuItemByIdMock.mockResolvedValueOnce(
      menuItemRow({
        menuIngredients: [{ id: "i1", ingredient: "Tortillas", quantityPerPerson: "2", unit: "ea", notes: null }],
      }),
    );
    const res = await kitchenRouter.request(`/kitchen/menu-items/${ITEM_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; menuIngredients: Array<{ ingredient: string }> };
    expect(body.id).toBe(ITEM_ID);
    expect(body.menuIngredients[0].ingredient).toBe("Tortillas");
  });

  it("returns 404 when the menu item isn't in the org", async () => {
    getMenuItemByIdMock.mockResolvedValueOnce(undefined);
    const res = await kitchenRouter.request(`/kitchen/menu-items/${ITEM_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});

describe("GET /kitchen/menu-items scope (ADR-132)", () => {
  const SCOPE_EVENT_ID = "55555555-5555-4555-8555-555555555555";

  it("reads the year's only event when the year resolves to one", async () => {
    resolveScopeMock.mockResolvedValueOnce({ eventId: SCOPE_EVENT_ID, year: 2026 });
    listMenuItemsMock.mockResolvedValueOnce([]);
    const res = await kitchenRouter.request("/kitchen/menu-items?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(resolveScopeMock).toHaveBeenCalledWith(ORG, { year: 2026, eventId: undefined });
    expect(listMenuItemsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ eventId: SCOPE_EVENT_ID }));
  });

  it("reads the annual rows when the year has no event", async () => {
    resolveScopeMock.mockResolvedValueOnce({ year: 2026 });
    listMenuItemsMock.mockResolvedValueOnce([]);
    const res = await kitchenRouter.request("/kitchen/menu-items?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const filters = listMenuItemsMock.mock.calls[0]?.[1] as { year?: number; eventId?: string };
    expect(filters.year).toBe(2026);
    expect(filters.eventId).toBeUndefined();
  });

  it("returns 409 EVENT_REQUIRED when the year matches several events", async () => {
    resolveScopeMock.mockRejectedValueOnce(new EventRequiredError(2026, []));
    const res = await kitchenRouter.request("/kitchen/menu-items?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("EVENT_REQUIRED");
    expect(listMenuItemsMock).not.toHaveBeenCalled();
  });

  it("returns 400 for a year outside the accepted range", async () => {
    const res = await kitchenRouter.request("/kitchen/menu-items?year=1", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(listMenuItemsMock).not.toHaveBeenCalled();
  });
});
