import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listVehiclePassesMock = vi.fn();
const getVehiclePassByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listVehiclePasses: listVehiclePassesMock,
    getVehiclePassById: getVehiclePassByIdMock,
  };
});

const { vehiclePassesRouter } = await import("../vehicle-passes");
const { errorHandler } = await import("../../../middleware/error-handler");

vehiclePassesRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const PASS_ID = "33333333-3333-4333-8333-333333333333";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

function passRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PASS_ID,
    orgId: ORG,
    userId: "44444444-4444-4444-8444-444444444444",
    year: 2026,
    vehiclePassStatus: "need_pass",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["vehicle-passes:read"],
    plan: "free",
  });
});

describe("GET /vehicle-passes", () => {
  it("lists vehicle-pass rows scoped to the key's org", async () => {
    listVehiclePassesMock.mockResolvedValueOnce([passRow()]);
    const res = await vehiclePassesRouter.request("/vehicle-passes?vehiclePassStatus=need_pass", {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ vehiclePassStatus: string }> };
    expect(body.data[0].vehiclePassStatus).toBe("need_pass");
    expect(listVehiclePassesMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ vehiclePassStatus: "need_pass", limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks vehicle-passes:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await vehiclePassesRouter.request("/vehicle-passes", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("GET /vehicle-passes/:id", () => {
  it("returns 404 when the row isn't in the org", async () => {
    getVehiclePassByIdMock.mockResolvedValueOnce(undefined);
    const res = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});
