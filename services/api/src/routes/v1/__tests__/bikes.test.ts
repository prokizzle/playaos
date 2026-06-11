import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock validateApiKey + the bike query helpers before importing the router so
// the apiKeyAuth middleware and route handlers use our stubs (no real DB).
const validateApiKeyMock = vi.fn();
const listBikesMock = vi.fn();
const getBikeByIdMock = vi.fn();
const createBikeMock = vi.fn();
const updateBikeMock = vi.fn();
const assignBikeMock = vi.fn();
const registerBikeInterestMock = vi.fn();
const getMemberBikeStatusMock = vi.fn();
const getProfileByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listBikes: listBikesMock,
    getBikeById: getBikeByIdMock,
    createBike: createBikeMock,
    updateBike: updateBikeMock,
    assignBike: assignBikeMock,
    registerBikeInterest: registerBikeInterestMock,
    getMemberBikeStatus: getMemberBikeStatusMock,
    getProfileById: getProfileByIdMock,
  };
});

const { bikesRouter } = await import("../bikes");
const { BikeConflictError, BikeNotFoundError, DuplicateBikeIdError } = await import("@playa-os/db");
const { errorHandler } = await import("../../../middleware/error-handler");

bikesRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const BIKE_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
const TYPE_ID = "55555555-5555-4555-8555-555555555555";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };
const JSON_HEADER = { ...AUTH_HEADER, "Content-Type": "application/json" };

function bikeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: BIKE_ID,
    bikeId: "BIKE-001",
    typeId: TYPE_ID,
    status: "available",
    currentRenterId: null,
    ownershipType: "camp_owned",
    ownerId: null,
    notes: null,
    orgId: ORG,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    bikeType: { id: TYPE_ID, name: "Cruiser" },
    profile_currentRenterId: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // Default: a fully-scoped key. Individual tests override to restrict.
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
  // Default: the member belongs to the org (cross-tenant guard passes).
  getProfileByIdMock.mockResolvedValue({ id: MEMBER_ID, orgId: ORG });
});

describe("GET /bikes", () => {
  it("lists the fleet scoped to the key's org", async () => {
    listBikesMock.mockResolvedValueOnce([bikeRow()]);
    const res = await bikesRouter.request("/bikes?status=available", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{ id: string; currentRenter: unknown }>;
    expect(body[0].id).toBe(BIKE_ID);
    expect(body[0].currentRenter).toBeNull();
    // org comes from the validated key, not from the request — org scoping.
    expect(listBikesMock).toHaveBeenCalledWith(ORG, { status: "available", typeId: undefined });
  });

  it("allows a read-scoped-only key to list", async () => {
    listBikesMock.mockResolvedValueOnce([]);
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: ["members:read"], plan: "free" });
    const res = await bikesRouter.request("/bikes", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
  });
});

describe("POST /bikes", () => {
  it("creates a bike and returns 201", async () => {
    createBikeMock.mockResolvedValueOnce({ id: BIKE_ID });
    getBikeByIdMock.mockResolvedValueOnce(bikeRow());
    const res = await bikesRouter.request("/bikes", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ bikeId: "BIKE-001", typeId: TYPE_ID }),
    });
    expect(res.status).toBe(201);
    expect(createBikeMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG, bikeId: "BIKE-001", typeId: TYPE_ID }),
    );
  });

  it("returns 409 when the bikeId already exists", async () => {
    createBikeMock.mockRejectedValueOnce(new DuplicateBikeIdError());
    const res = await bikesRouter.request("/bikes", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ bikeId: "BIKE-001", typeId: TYPE_ID }),
    });
    expect(res.status).toBe(409);
  });

  it("returns 404 when the bike type isn't in the org (cross-tenant guard)", async () => {
    createBikeMock.mockRejectedValueOnce(new BikeNotFoundError("Bike type not found"));
    const res = await bikesRouter.request("/bikes", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ bikeId: "BIKE-001", typeId: TYPE_ID }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 403 when the key lacks members:write", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: ["members:read"], plan: "free" });
    const res = await bikesRouter.request("/bikes", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ bikeId: "BIKE-001", typeId: TYPE_ID }),
    });
    expect(res.status).toBe(403);
    expect(createBikeMock).not.toHaveBeenCalled();
  });
});

describe("PATCH /bikes/:id", () => {
  it("updates a bike", async () => {
    updateBikeMock.mockResolvedValueOnce({ id: BIKE_ID });
    getBikeByIdMock.mockResolvedValueOnce(bikeRow({ status: "maintenance" }));
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}`, {
      method: "PATCH",
      headers: JSON_HEADER,
      body: JSON.stringify({ status: "maintenance" }),
    });
    expect(res.status).toBe(200);
    expect(updateBikeMock).toHaveBeenCalledWith(BIKE_ID, ORG, { status: "maintenance" });
  });

  it("returns 404 when the bike isn't in the org", async () => {
    updateBikeMock.mockResolvedValueOnce(null);
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}`, {
      method: "PATCH",
      headers: JSON_HEADER,
      body: JSON.stringify({ status: "retired" }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 404 when the replacement bike type isn't in the org", async () => {
    updateBikeMock.mockRejectedValueOnce(new BikeNotFoundError("Bike type not found"));
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}`, {
      method: "PATCH",
      headers: JSON_HEADER,
      body: JSON.stringify({ typeId: TYPE_ID }),
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /bikes/:id/assign", () => {
  it("assigns a bike to a member", async () => {
    assignBikeMock.mockResolvedValueOnce({ rentalId: "rental-1" });
    getBikeByIdMock.mockResolvedValueOnce(bikeRow({ status: "rented", currentRenterId: MEMBER_ID }));
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}/assign`, {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rentalId: string };
    expect(body.rentalId).toBe("rental-1");
    expect(assignBikeMock).toHaveBeenCalledWith({ orgId: ORG, bikeId: BIKE_ID, memberId: MEMBER_ID });
  });

  it("returns 409 when the bike is not available", async () => {
    assignBikeMock.mockRejectedValueOnce(new BikeConflictError("Bike is not available for assignment"));
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}/assign`, {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(409);
  });

  it("returns 404 when the bike doesn't exist", async () => {
    assignBikeMock.mockRejectedValueOnce(new BikeNotFoundError());
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}/assign`, {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 404 when the member is not in this org (cross-tenant guard)", async () => {
    getProfileByIdMock.mockResolvedValueOnce(undefined);
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}/assign`, {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(404);
    expect(assignBikeMock).not.toHaveBeenCalled();
  });
});

describe("POST /members/bikes/interest", () => {
  it("registers interest and returns 201", async () => {
    registerBikeInterestMock.mockResolvedValueOnce({ rentalId: "rental-2" });
    const res = await bikesRouter.request("/members/bikes/interest", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID, typeId: TYPE_ID, year: 2026 }),
    });
    expect(res.status).toBe(201);
    expect(registerBikeInterestMock).toHaveBeenCalledWith({
      orgId: ORG,
      memberId: MEMBER_ID,
      typeId: TYPE_ID,
      year: 2026,
    });
  });

  it("returns 409 when the member already has an active rental", async () => {
    registerBikeInterestMock.mockRejectedValueOnce(
      new BikeConflictError("Member already has an active bike reservation"),
    );
    const res = await bikesRouter.request("/members/bikes/interest", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID, typeId: TYPE_ID }),
    });
    expect(res.status).toBe(409);
  });

  it("returns 404 when the member is not in this org (cross-tenant guard)", async () => {
    getProfileByIdMock.mockResolvedValueOnce(undefined);
    const res = await bikesRouter.request("/members/bikes/interest", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID, typeId: TYPE_ID }),
    });
    expect(res.status).toBe(404);
    expect(registerBikeInterestMock).not.toHaveBeenCalled();
  });

  it("returns 404 when the bike type isn't in the org (cross-tenant guard)", async () => {
    registerBikeInterestMock.mockRejectedValueOnce(new BikeNotFoundError("Bike type not found"));
    const res = await bikesRouter.request("/members/bikes/interest", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID, typeId: TYPE_ID }),
    });
    expect(res.status).toBe(404);
  });
});

describe("GET /members/bikes/status", () => {
  it("returns the member's active rentals scoped to org + member", async () => {
    getMemberBikeStatusMock.mockResolvedValueOnce([
      {
        id: "rental-3",
        memberId: MEMBER_ID,
        bikeId: BIKE_ID,
        typeId: TYPE_ID,
        year: 2026,
        status: "checked_out",
        depositAmount: "50.00",
        checkedOutAt: "2026-01-02T00:00:00Z",
        createdAt: "2026-01-01T00:00:00Z",
        bikeInventory: { id: BIKE_ID, bikeId: "BIKE-001", status: "rented" },
        bikeType: { id: TYPE_ID, name: "Cruiser" },
      },
    ]);
    const res = await bikesRouter.request(`/members/bikes/status?memberId=${MEMBER_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{ status: string; bike: { id: string } }>;
    expect(body[0].status).toBe("checked_out");
    expect(body[0].bike.id).toBe(BIKE_ID);
    expect(getMemberBikeStatusMock).toHaveBeenCalledWith(ORG, MEMBER_ID);
  });

  it("returns 404 when the member is not in this org (cross-tenant guard)", async () => {
    getProfileByIdMock.mockResolvedValueOnce(undefined);
    const res = await bikesRouter.request(`/members/bikes/status?memberId=${MEMBER_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
    expect(getMemberBikeStatusMock).not.toHaveBeenCalled();
  });
});
