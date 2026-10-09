import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const upsertMemberTicketFieldsMock = vi.fn();
const listVehiclePassesMock = vi.fn();
const getVehiclePassByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    upsertMemberTicketFields: upsertMemberTicketFieldsMock,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    listVehiclePasses: listVehiclePassesMock,
    getVehiclePassById: getVehiclePassByIdMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const upsertCampYearMock = vi.fn();
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  upsertCampYear: (...args: unknown[]) => upsertCampYearMock(...args),
}));

const { vehiclePassesRouter } = await import("../vehicle-passes");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");

vehiclePassesRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const PASS_ID = "33333333-3333-4333-8333-333333333333";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };

function passRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PASS_ID,
    orgId: ORG,
    userId: "44444444-4444-4444-8444-444444444444",
    year: 2026,
    vehiclePassStatus: "need_pass",
    vehiclePassConfirmation: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  upsertMemberTicketFieldsMock.mockReset();
  asAdmin();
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

describe("member scoping (PLA-1195)", () => {
  it.each(["/vehicle-passes", `/vehicle-passes/${PASS_ID}`])(
    "GET %s returns 401 with an org key but no member token",
    async (path) => {
      const res = await vehiclePassesRouter.request(path, { headers: ORG_KEY_ONLY });
      expect(res.status).toBe(401);
      expect(listVehiclePassesMock).not.toHaveBeenCalled();
      expect(getVehiclePassByIdMock).not.toHaveBeenCalled();
    },
  );

  it("pins a non-admin member's list to their own rows", async () => {
    listVehiclePassesMock.mockResolvedValue([]);
    await vehiclePassesRouter.request("/vehicle-passes", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(listVehiclePassesMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ userId: SELF_PROFILE_ID }));
  });

  it("returns 403 when a non-admin member filters by someone else", async () => {
    const res = await vehiclePassesRouter.request(`/vehicle-passes?userId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(listVehiclePassesMock).not.toHaveBeenCalled();
  });

  it("returns 404 when a non-admin member fetches someone else's row, 200 for their own", async () => {
    getVehiclePassByIdMock.mockResolvedValueOnce(passRow({ userId: OTHER_PROFILE_ID }));
    const foreign = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(foreign.status).toBe(404);

    getVehiclePassByIdMock.mockResolvedValueOnce(passRow({ userId: SELF_PROFILE_ID }));
    const own = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(own.status).toBe(200);
  });

  it("lets an admin list the whole camp (no userId filter)", async () => {
    listVehiclePassesMock.mockResolvedValue([]);
    await vehiclePassesRouter.request("/vehicle-passes", { headers: AUTH_HEADER });
    expect(listVehiclePassesMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ userId: undefined }));
  });
});

describe("PATCH /vehicle-passes/{id} (PLA-1266)", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG,
      keyId: "k",
      scopes: ["vehicle-passes:read", "vehicle-passes:write"],
      plan: "free",
    });
    upsertCampYearMock.mockResolvedValue(undefined);
  });

  it("updates the vehicle-pass status", async () => {
    getVehiclePassByIdMock.mockResolvedValue(passRow());
    const res = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassStatus: "have_pass" }),
    });
    expect(res.status).toBe(200);
    expect(upsertCampYearMock).toHaveBeenCalledWith("44444444-4444-4444-8444-444444444444", 2026, ORG, {
      vehiclePassStatus: "have_pass",
    });
  });

  it("preserves the Waffles not-needed status and confirmation number", async () => {
    getVehiclePassByIdMock.mockResolvedValue(passRow());
    const res = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassStatus: "not_needed", vehiclePassConfirmation: "VP-123" }),
    });
    expect(res.status).toBe(200);
    expect(upsertCampYearMock).toHaveBeenCalledWith("44444444-4444-4444-8444-444444444444", 2026, ORG, {
      vehiclePassStatus: "not_needed",
      vehiclePassConfirmation: "VP-123",
    });
  });

  it("returns 404 when the row is missing", async () => {
    getVehiclePassByIdMock.mockResolvedValue(undefined);
    const res = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassStatus: "have_pass" }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 403 for a non-admin member", async () => {
    const res = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassStatus: "have_pass" }),
    });
    expect(res.status).toBe(403);
  });
});

describe("PUT member/year vehicle-passes", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG, keyId: "key", scopes: ["vehicle-passes:write"], plan: "free" });
  });
  it("upserts by member and year, preserving omitted fields and accepting null", async () => {
    upsertMemberTicketFieldsMock.mockResolvedValue(passRow());
    const res = await vehiclePassesRouter.request(`/members/${SELF_PROFILE_ID}/vehicle-passes/2027`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassConfirmation: null }),
    });
    expect(res.status).toBe(200);
    expect(upsertMemberTicketFieldsMock).toHaveBeenCalledWith(SELF_PROFILE_ID, 2027, ORG, {
      vehiclePassConfirmation: null,
    });
  });
  it("rejects member callers before writing", async () => {
    const res = await vehiclePassesRouter.request(`/members/${SELF_PROFILE_ID}/vehicle-passes/2027`, {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassConfirmation: null }),
    });
    expect(res.status).toBe(403);
    expect(upsertMemberTicketFieldsMock).not.toHaveBeenCalled();
  });
  it("rejects org-key-only callers", async () => {
    const res = await vehiclePassesRouter.request(`/members/${SELF_PROFILE_ID}/vehicle-passes/2027`, {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassConfirmation: null }),
    });
    expect(res.status).toBe(401);
    expect(upsertMemberTicketFieldsMock).not.toHaveBeenCalled();
  });
  it("returns 404 for a member from another camp", async () => {
    const { InvalidMemberError } = await import("@playa-os/db");
    upsertMemberTicketFieldsMock.mockRejectedValue(new InvalidMemberError());
    const res = await vehiclePassesRouter.request(`/members/${OTHER_PROFILE_ID}/vehicle-passes/2027`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassConfirmation: null }),
    });
    expect(res.status).toBe(404);
  });
});
