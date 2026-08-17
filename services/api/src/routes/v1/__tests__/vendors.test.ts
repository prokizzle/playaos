import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listVendorsMock = vi.fn();
const getVendorByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listVendors: listVendorsMock,
    getVendorById: getVendorByIdMock,
  };
});

const { vendorsRouter } = await import("../vendors");
const { errorHandler } = await import("../../../middleware/error-handler");

vendorsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const VENDOR_ID = "33333333-3333-4333-8333-333333333333";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

function vendorRow(overrides: Record<string, unknown> = {}) {
  return {
    id: VENDOR_ID,
    orgId: ORG,
    name: "Desert Power Co",
    contactName: null,
    contactEmail: null,
    contactPhone: null,
    serviceType: "power",
    vendorType: "contractor",
    year: 2026,
    website: null,
    onPlayaAddress: null,
    notes: null,
    contractUrl: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["vendors:read"],
    plan: "free",
  });
});

describe("GET /vendors", () => {
  it("lists vendors scoped to the key's org", async () => {
    listVendorsMock.mockResolvedValueOnce([vendorRow()]);
    const res = await vendorsRouter.request("/vendors?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ id: string }> };
    expect(body.data[0].id).toBe(VENDOR_ID);
    expect(listVendorsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ year: 2026, limit: 51, offset: 0 }));
  });

  it("returns 403 when the key lacks vendors:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await vendorsRouter.request("/vendors", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listVendorsMock).not.toHaveBeenCalled();
  });
});

describe("GET /vendors/:id", () => {
  it("returns a vendor", async () => {
    getVendorByIdMock.mockResolvedValueOnce(vendorRow());
    const res = await vendorsRouter.request(`/vendors/${VENDOR_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { id: string }).id).toBe(VENDOR_ID);
  });

  it("returns 404 when the vendor isn't in the org", async () => {
    getVendorByIdMock.mockResolvedValueOnce(undefined);
    const res = await vendorsRouter.request(`/vendors/${VENDOR_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});
