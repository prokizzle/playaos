import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listVendorsMock = vi.fn();
const getVendorByIdMock = vi.fn();
const resolveEventScopeMock = vi.fn();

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

vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: resolveEventScopeMock,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));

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
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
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

describe("GET /vendors with an event scope (ADR-132)", () => {
  const EVENT = "44444444-4444-4444-8444-444444444444";
  const event = { id: EVENT, name: "Regional", slug: "regional", startDate: "2026-03-01", endDate: null };

  it("keeps the organization-wide read when neither eventId nor year is sent", async () => {
    listVendorsMock.mockResolvedValueOnce([]);
    await vendorsRouter.request("/vendors", { headers: AUTH_HEADER });
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(listVendorsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ year: undefined }));
  });

  it("lists the vendors engaged for an explicit event, bounded to its start year's unattributed ones", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    listVendorsMock.mockResolvedValueOnce([vendorRow()]);
    const res = await vendorsRouter.request(`/vendors?eventId=${EVENT}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG, year: undefined, eventId: EVENT });
    const filters = listVendorsMock.mock.calls[0][1];
    expect(filters).toMatchObject({ eventId: EVENT, year: Number(event.startDate.slice(0, 4)) });
  });

  it("resolves an unambiguous year to its one event and keeps that year's vendors", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    listVendorsMock.mockResolvedValueOnce([]);
    await vendorsRouter.request("/vendors?year=2026", { headers: AUTH_HEADER });
    expect(listVendorsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ eventId: EVENT, year: 2026 }));
  });

  it("returns 409 EVENT_REQUIRED for a year with several events", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event_required", year: 2026, candidates: [event] });
    const res = await vendorsRouter.request("/vendors?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("EVENT_REQUIRED");
    expect(listVendorsMock).not.toHaveBeenCalled();
  });

  it("returns 404 for an event outside the organization", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event_not_found", eventId: EVENT });
    const res = await vendorsRouter.request(`/vendors?eventId=${EVENT}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
    expect(listVendorsMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed eventId with the standard 400 envelope", async () => {
    const res = await vendorsRouter.request("/vendors?eventId=nope", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("VALIDATION");
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
  });
});
