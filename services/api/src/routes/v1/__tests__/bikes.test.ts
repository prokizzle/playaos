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
const cancelBikeRentalMock = vi.fn();
const getProfileByIdMock = vi.fn();
const listAdminBikeInventoryMock = vi.fn();
const listActiveBikeTypesMock = vi.fn();
const listAdminBikeRentalsMock = vi.fn();
const resolveEventScopeMock = vi.fn();
// No legacy camp-year mapping by default: an event's camp year is its start year (playa-0i3qp.11.107).
const getEventCampYearMock = vi.fn(async (_orgId: string, event: { startDate: string | null }) =>
  event.startDate ? Number(event.startDate.slice(0, 4)) : null,
);
const getActiveYearMock = vi.fn();
const assignEventBikeMock = vi.fn();
const reserveEventBikeMock = vi.fn();
const loadBikeWaiverStatusMock = vi.fn();

vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: resolveEventScopeMock,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  getEventCampYear: getEventCampYearMock,
}));
vi.mock("@playa-os/portal-data/bikes/writers", () => ({
  assignEventBike: assignEventBikeMock,
  reserveEventBike: reserveEventBikeMock,
  NOT_TAKING_PART: "You are not taking part in this event",
}));
vi.mock("@playa-os/portal-data/bikes/waiver-scope", () => ({ loadBikeWaiverStatus: loadBikeWaiverStatusMock }));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    listBikes: listBikesMock,
    getBikeById: getBikeByIdMock,
    createBike: createBikeMock,
    updateBike: updateBikeMock,
    assignBike: assignBikeMock,
    registerBikeInterest: registerBikeInterestMock,
    getMemberBikeStatus: getMemberBikeStatusMock,
    getProfileById: getProfileByIdMock,
    listAdminBikeInventory: listAdminBikeInventoryMock,
    listActiveBikeTypes: listActiveBikeTypesMock,
    listAdminBikeRentals: listAdminBikeRentalsMock,
  };
});

vi.mock("@playa-os/portal-data/bikes/cancel-rental", () => ({ cancelMemberBikeRental: cancelBikeRentalMock }));

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: getActiveYearMock }));

const { bikesRouter } = await import("../bikes");
const { BikeConflictError, BikeNotFoundError, DuplicateBikeIdError } = await import("@playa-os/db");
const { errorHandler } = await import("../../../middleware/error-handler");
const { AdminBikeError } = await import("@playa-os/portal-data/members/admin-bike-error");
const { ValidationError } = await import("@playa-os/portal-infra/errors");
const { bikeRentalScopeCondition } = await import("@playa-os/portal-data/members/bike-rental-scope");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");

bikesRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const BIKE_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
const TYPE_ID = "55555555-5555-4555-8555-555555555555";
const EVENT_ID = "77777777-7777-4777-8777-777777777777";
const event = { id: EVENT_ID, name: "Main", slug: "main", status: "published", startDate: "2027-08-29" };
const eventScope = { id: EVENT_ID, name: "Main", slug: "main", startDate: "2027-08-29" };
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };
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

function adminBikeRentalRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "66666666-6666-4666-8666-666666666666",
    memberId: MEMBER_ID,
    bikeId: BIKE_ID,
    typeId: TYPE_ID,
    year: 2026,
    status: "reserved",
    waiverSignedAt: null,
    waiverDocumentId: null,
    paymentTransactionId: null,
    depositPaid: false,
    depositAmount: "50.00",
    checkedOutAt: null,
    checkedOutBy: null,
    returnedAt: null,
    returnedTo: null,
    depositStatus: "pending",
    damageNotes: null,
    createdAt: "2026-01-02T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
    orgId: ORG,
    eventId: null,
    profile_memberId: { name: "Rider", email: "rider@example.com" },
    bikeType: { name: "Cruiser" },
    bikeInventory: { bikeId: "B-1" },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  // Default: a fully-scoped key. Individual tests override to restrict.
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
  // Default: the member belongs to the org (cross-tenant guard passes).
  getProfileByIdMock.mockResolvedValue({ id: MEMBER_ID, orgId: ORG });
  // Default: the configured camp year has no event, so writes take the annual path.
  resolveEventScopeMock.mockReset();
  getActiveYearMock.mockReset();
  getActiveYearMock.mockResolvedValue({ year: 2026 });
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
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

describe("admin bike reads", () => {
  it("lists camp-owned inventory and normalizes renter relation name", async () => {
    listAdminBikeInventoryMock.mockResolvedValueOnce([{ ...bikeRow(), profile_currentRenterId: { name: "Rider" } }]);
    const res = await bikesRouter.request("/admin/bikes/inventory", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject([{ currentRenter: { name: "Rider" } }]);
    expect(listAdminBikeInventoryMock).toHaveBeenCalledWith(ORG);
  });

  it("lists active bike types", async () => {
    listActiveBikeTypesMock.mockResolvedValueOnce([{ id: TYPE_ID, name: "Cruiser" }]);
    const res = await bikesRouter.request("/admin/bikes/types", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ id: TYPE_ID, name: "Cruiser" }]);
    expect(listActiveBikeTypesMock).toHaveBeenCalledWith(ORG);
  });

  it("lists open rentals for requested camp year with joined legacy shape", async () => {
    listAdminBikeRentalsMock.mockResolvedValueOnce([adminBikeRentalRow()]);
    const res = await bikesRouter.request("/admin/bikes/rentals?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      {
        id: "66666666-6666-4666-8666-666666666666",
        memberId: MEMBER_ID,
        bikeId: BIKE_ID,
        typeId: TYPE_ID,
        year: 2026,
        status: "reserved",
        waiverSignedAt: null,
        waiverDocumentId: null,
        paymentTransactionId: null,
        depositPaid: false,
        depositAmount: "50.00",
        checkedOutAt: null,
        checkedOutBy: null,
        returnedAt: null,
        returnedTo: null,
        depositStatus: "pending",
        damageNotes: null,
        createdAt: "2026-01-02T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
        orgId: ORG,
        eventId: null,
        member: { name: "Rider", email: "rider@example.com" },
        bikeType: { name: "Cruiser" },
        bike: { bikeId: "B-1" },
      },
    ]);
    expect(listAdminBikeRentalsMock).toHaveBeenCalledWith(
      ORG,
      bikeRentalScopeCondition(ORG, { kind: "annual", year: 2026 }),
      2026,
    );
  });

  it("lists one event's rentals, including its legacy-year rentals", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    listAdminBikeRentalsMock.mockResolvedValueOnce([adminBikeRentalRow({ eventId: EVENT_ID, year: 2027 })]);
    const res = await bikesRouter.request(`/admin/bikes/rentals?eventId=${EVENT_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject([{ eventId: EVENT_ID }]);
    expect(listAdminBikeRentalsMock).toHaveBeenCalledWith(
      ORG,
      bikeRentalScopeCondition(ORG, { kind: "event", event: eventScope }),
      2027,
    );
  });

  it("requires a scope, never defaulting the year", async () => {
    const res = await bikesRouter.request("/admin/bikes/rentals", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(listAdminBikeRentalsMock).not.toHaveBeenCalled();
  });

  it.each([
    ["an ambiguous year", { status: "event_required", year: 2027, candidates: [{ ...event, endDate: null }] }, 409],
    ["a foreign-org event", { status: "event_not_found", eventId: EVENT_ID }, 404],
    ["a year that disagrees with eventId", { status: "year_mismatch", eventId: EVENT_ID, year: 2026 }, 400],
  ])("refuses %s without reading rentals", async (_label, resolution, status) => {
    resolveEventScopeMock.mockResolvedValue(resolution);
    const res = await bikesRouter.request(`/admin/bikes/rentals?year=2027&eventId=${EVENT_ID}`, {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(status);
    expect(listAdminBikeRentalsMock).not.toHaveBeenCalled();
  });

  it("requires admin member identity, not org key alone or member role", async () => {
    expect((await bikesRouter.request("/admin/bikes/inventory", { headers: ORG_KEY_ONLY })).status).toBe(401);
    expect(
      (await bikesRouter.request("/admin/bikes/inventory", { headers: { ...ORG_KEY_ONLY, ...asMember() } })).status,
    ).toBe(403);
    expect(listAdminBikeInventoryMock).not.toHaveBeenCalled();
  });
});

describe("GET /bikes/:id (PLA-1206)", () => {
  it("returns a bike scoped to the key's org", async () => {
    getBikeByIdMock.mockResolvedValueOnce(bikeRow());
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe(BIKE_ID);
    expect(getBikeByIdMock).toHaveBeenCalledWith(BIKE_ID, ORG);
  });

  it("returns 404 when the bike is not in the org", async () => {
    getBikeByIdMock.mockResolvedValueOnce(undefined);
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });

  it("allows a read-scoped-only key", async () => {
    getBikeByIdMock.mockResolvedValueOnce(bikeRow());
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: ["members:read"], plan: "free" });
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
  });

  it("returns 403 when the key lacks members:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: ["members:write"], plan: "free" });
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(getBikeByIdMock).not.toHaveBeenCalled();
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
    // The acting admin is recorded as the one who checked the bike out (playa-0i3qp.11.65).
    expect(assignBikeMock).toHaveBeenCalledWith({
      orgId: ORG,
      bikeId: BIKE_ID,
      memberId: MEMBER_ID,
      year: 2026,
      assignedByProfileId: SELF_PROFILE_ID,
    });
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
        eventId: null,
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
    // An active admin sees rentals under draft events (ADR-128).
    expect(getMemberBikeStatusMock).toHaveBeenCalledWith(ORG, MEMBER_ID, { hideDraftEvents: false });
  });

  it("leaves a non-admin member's rentals under draft events out, in the query (playa-0i3qp.11.127)", async () => {
    getMemberBikeStatusMock.mockResolvedValueOnce([]);
    const res = await bikesRouter.request("/members/bikes/status", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(res.status).toBe(200);
    expect(getMemberBikeStatusMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { hideDraftEvents: true });
  });

  it("returns 404 when the member is not in this org (cross-tenant guard)", async () => {
    getProfileByIdMock.mockResolvedValueOnce(undefined);
    const res = await bikesRouter.request(`/members/bikes/status?memberId=${MEMBER_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
    expect(getMemberBikeStatusMock).not.toHaveBeenCalled();
  });
});

describe("member scoping (PLA-1195)", () => {
  it("GET /bikes stays org-level: an org key alone is enough", async () => {
    listBikesMock.mockResolvedValueOnce([]);
    const res = await bikesRouter.request("/bikes", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
  });

  it("GET /bikes/:id stays org-level: an org key alone is enough (PLA-1206)", async () => {
    getBikeByIdMock.mockResolvedValueOnce(bikeRow());
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
  });

  it.each([
    ["POST", `/bikes/${BIKE_ID}/assign`, JSON.stringify({ memberId: MEMBER_ID })],
    ["POST", "/members/bikes/interest", JSON.stringify({ memberId: MEMBER_ID, typeId: TYPE_ID })],
    ["GET", `/members/bikes/status?memberId=${MEMBER_ID}`, undefined],
  ])("%s %s returns 401 with an org key but no member token", async (method, path, body) => {
    const res = await bikesRouter.request(path, {
      method,
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body,
    });
    expect(res.status).toBe(401);
    expect(assignBikeMock).not.toHaveBeenCalled();
    expect(registerBikeInterestMock).not.toHaveBeenCalled();
    expect(getMemberBikeStatusMock).not.toHaveBeenCalled();
  });

  it("returns 403 when a non-admin member registers interest for someone else", async () => {
    const res = await bikesRouter.request("/members/bikes/interest", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: OTHER_PROFILE_ID, typeId: TYPE_ID }),
    });
    expect(res.status).toBe(403);
    expect(registerBikeInterestMock).not.toHaveBeenCalled();
  });

  it("defaults a non-admin member's rental status to themselves when memberId is omitted", async () => {
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG });
    getMemberBikeStatusMock.mockResolvedValueOnce([]);
    const res = await bikesRouter.request("/members/bikes/status", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(res.status).toBe(200);
    expect(getMemberBikeStatusMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { hideDraftEvents: true });
  });

  it("returns 400 when an admin omits memberId (there is no 'whole camp' status)", async () => {
    const res = await bikesRouter.request("/members/bikes/status", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(getMemberBikeStatusMock).not.toHaveBeenCalled();
  });

  it("reads a non-admin member's own rental status, and 403s for someone else's", async () => {
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG });
    getMemberBikeStatusMock.mockResolvedValueOnce([]);
    const own = await bikesRouter.request(`/members/bikes/status?memberId=${SELF_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(own.status).toBe(200);
    expect(getMemberBikeStatusMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { hideDraftEvents: true });

    const other = await bikesRouter.request(`/members/bikes/status?memberId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(other.status).toBe(403);
    expect(getMemberBikeStatusMock).toHaveBeenCalledTimes(1);
  });
});

describe("omitted memberId on member-target endpoints (PLA-1195)", () => {
  it("registers interest for the acting member when memberId is omitted", async () => {
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG });
    registerBikeInterestMock.mockResolvedValueOnce({ rentalId: "rental-9" });
    const res = await bikesRouter.request("/members/bikes/interest", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ typeId: TYPE_ID }),
    });
    expect(res.status).toBe(201);
    expect(registerBikeInterestMock).toHaveBeenCalledWith(expect.objectContaining({ memberId: SELF_PROFILE_ID }));
  });

  it("returns 400 when an admin omits memberId on assign", async () => {
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}/assign`, {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION" });
    expect(assignBikeMock).not.toHaveBeenCalled();
  });

  it("403s a non-admin member before the body is validated, so a missing memberId is never a 400", async () => {
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ year: "not-a-year" }),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "FORBIDDEN" });
    expect(assignBikeMock).not.toHaveBeenCalled();
  });
});

const RENTAL_ID = "66666666-6666-4666-8666-666666666666";

describe("DELETE /members/bikes/{rentalId} (PLA-1232)", () => {
  it("cancels the acting member's rental", async () => {
    cancelBikeRentalMock.mockResolvedValueOnce({ id: RENTAL_ID });
    const res = await bikesRouter.request(`/members/bikes/${RENTAL_ID}`, {
      method: "DELETE",
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ cancelled: true });
    expect(cancelBikeRentalMock).toHaveBeenCalledWith({
      orgId: ORG,
      memberId: SELF_PROFILE_ID,
      rentalId: RENTAL_ID,
      hideDrafts: true,
    });
  });

  it("401s without a member token", async () => {
    const res = await bikesRouter.request(`/members/bikes/${RENTAL_ID}`, {
      method: "DELETE",
      headers: ORG_KEY_ONLY,
    });
    expect(res.status).toBe(401);
    expect(cancelBikeRentalMock).not.toHaveBeenCalled();
  });

  it("404s when the rental is missing or not cancellable", async () => {
    cancelBikeRentalMock.mockRejectedValueOnce(new BikeNotFoundError("Rental not found or cannot be cancelled"));
    const res = await bikesRouter.request(`/members/bikes/${RENTAL_ID}`, {
      method: "DELETE",
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(404);
  });

  it("403s EVENT_READ_ONLY when the rental's event is archived (playa-0i3qp.11.2.33)", async () => {
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    cancelBikeRentalMock.mockRejectedValueOnce(new EventReadOnlyError("abababab-abab-4bab-8bab-abababababab"));
    const res = await bikesRouter.request(`/members/bikes/${RENTAL_ID}`, {
      method: "DELETE",
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({
      code: "EVENT_READ_ONLY",
      error: "This event is archived and read-only",
      details: { eventId: "abababab-abab-4bab-8bab-abababababab" },
    });
  });
});

describe("event-scoped bike writes (playa-0i3qp.11.3.10)", () => {
  const assign = (body: Record<string, unknown>) =>
    bikesRouter.request(`/bikes/${BIKE_ID}/assign`, {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify(body),
    });
  const interest = (body: Record<string, unknown>) =>
    bikesRouter.request("/members/bikes/interest", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify(body),
    });

  beforeEach(() => {
    assignEventBikeMock.mockReset();
    reserveEventBikeMock.mockReset();
    loadBikeWaiverStatusMock.mockReset();
    getBikeByIdMock.mockResolvedValue(bikeRow({ status: "rented" }));
    loadBikeWaiverStatusMock.mockResolvedValue({ documentId: "doc-1", signed: true });
  });

  it("assigns in an event through the event writer, with the event's year", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    assignEventBikeMock.mockResolvedValueOnce({ rentalId: "rental-e" });
    const res = await assign({ memberId: MEMBER_ID, eventId: EVENT_ID });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ rentalId: "rental-e" });
    expect(assignEventBikeMock).toHaveBeenCalledWith(ORG, {
      actorId: SELF_PROFILE_ID,
      memberId: MEMBER_ID,
      bikeInventoryId: BIKE_ID,
      scope: { kind: "event", event: eventScope, year: 2027 },
    });
    expect(assignBikeMock).not.toHaveBeenCalled();
  });

  it("assigns in a mapped event with its mapped camp year, not its start year (playa-0i3qp.11.107)", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    getEventCampYearMock.mockResolvedValueOnce(2026);
    assignEventBikeMock.mockResolvedValueOnce({ rentalId: "rental-e" });
    const res = await assign({ memberId: MEMBER_ID, eventId: EVENT_ID });
    expect(res.status).toBe(200);
    expect(assignEventBikeMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ scope: { kind: "event", event: eventScope, year: 2026 } }),
    );
  });

  it("lets an undated mapped event reach the writer, which asks for its dates (playa-0i3qp.11.107)", async () => {
    const undated = { ...event, startDate: null };
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: undated });
    getEventCampYearMock.mockResolvedValueOnce(2025);
    assignEventBikeMock.mockRejectedValueOnce(
      new AdminBikeError("validation", "Set the event's dates", "EVENT_WINDOW_REQUIRED"),
    );
    const res = await assign({ memberId: MEMBER_ID, eventId: EVENT_ID });
    // Before .11.107 this was the resolver's 400 "This event has no start date"; the write now fails in the writer.
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "EVENT_WINDOW_REQUIRED" });
    expect(assignEventBikeMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ scope: { kind: "event", event: { ...eventScope, startDate: null }, year: 2025 } }),
    );
  });

  it("403s a non-admin member assigning themselves in an event, writing nothing", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ eventId: EVENT_ID }),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "FORBIDDEN" });
    expect(assignEventBikeMock).not.toHaveBeenCalled();
  });

  it.each([
    ["themselves", {}],
    ["another member", { memberId: OTHER_PROFILE_ID }],
  ])("403s a non-admin member assigning %s on the annual path, writing nothing", async (_label, target) => {
    resolveEventScopeMock.mockResolvedValue({ status: "annual", year: 2026 });
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ ...target, year: 2026 }),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "FORBIDDEN" });
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(getProfileByIdMock).not.toHaveBeenCalled();
    expect(assignBikeMock).not.toHaveBeenCalled();
  });

  it.each([
    [
      "an unavailable bike",
      new AdminBikeError("conflict", "Bike is not available", "BIKE_NOT_AVAILABLE"),
      409,
      "BIKE_NOT_AVAILABLE",
    ],
    [
      "another active rental",
      new AdminBikeError("conflict", "Active rental", "ACTIVE_RENTAL_EXISTS"),
      409,
      "ACTIVE_RENTAL_EXISTS",
    ],
    ["a member not taking part", new ValidationError("You are not taking part in this event"), 400, "NOT_TAKING_PART"],
    ["a missing member", new AdminBikeError("not_found", "Member not found"), 404, "NOT_FOUND"],
    [
      "an event with no dates",
      new AdminBikeError("validation", "Set the event's dates", "EVENT_WINDOW_REQUIRED"),
      400,
      "EVENT_WINDOW_REQUIRED",
    ],
  ])("maps an event assign refused for %s", async (_label, error, status, code) => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    assignEventBikeMock.mockRejectedValueOnce(error);
    const res = await assign({ memberId: MEMBER_ID, eventId: EVENT_ID });
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ code });
  });

  it("registers event interest through the event writer with the event's waiver", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    reserveEventBikeMock.mockResolvedValueOnce({ id: "rental-i", status: "pending_payment", depositAmount: null });
    const res = await interest({ memberId: MEMBER_ID, typeId: TYPE_ID, eventId: EVENT_ID });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ rentalId: "rental-i" });
    const scope = { kind: "event", event: eventScope, year: 2027 };
    expect(loadBikeWaiverStatusMock).toHaveBeenCalledWith(ORG, MEMBER_ID, scope);
    expect(reserveEventBikeMock).toHaveBeenCalledWith(ORG, scope, MEMBER_ID, TYPE_ID, {
      documentId: "doc-1",
      signed: true,
    });
    expect(registerBikeInterestMock).not.toHaveBeenCalled();
  });

  it.each([
    ["an ambiguous year", { status: "event_required", year: 2027, candidates: [{ ...event, endDate: null }] }, 409],
    ["a foreign-org event", { status: "event_not_found", eventId: EVENT_ID }, 404],
    ["an archived event", { status: "event", event: { ...event, status: "archived" } }, 403],
  ])("refuses assign and interest for %s, writing nothing", async (_label, resolution, status) => {
    resolveEventScopeMock.mockResolvedValue(resolution);
    expect((await assign({ memberId: MEMBER_ID, year: 2027 })).status).toBe(status);
    expect((await interest({ memberId: MEMBER_ID, typeId: TYPE_ID, year: 2027 })).status).toBe(status);
    expect(assignBikeMock).not.toHaveBeenCalled();
    expect(assignEventBikeMock).not.toHaveBeenCalled();
    expect(registerBikeInterestMock).not.toHaveBeenCalled();
    expect(reserveEventBikeMock).not.toHaveBeenCalled();
  });

  it("403s a member naming an event on assign before the event is resolved", async () => {
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ eventId: EVENT_ID }),
    });
    expect(res.status).toBe(403);
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(assignEventBikeMock).not.toHaveBeenCalled();
  });

  it("403s a member's year-only assign before the year is resolved, writing nothing", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    const res = await bikesRouter.request(`/bikes/${BIKE_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ year: 2027 }),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "FORBIDDEN" });
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(assignEventBikeMock).not.toHaveBeenCalled();
    expect(assignBikeMock).not.toHaveBeenCalled();
  });

  it("hides a draft event from a member's interest, and keeps it for an admin", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "draft" } });
    const asMemberRes = await bikesRouter.request("/members/bikes/interest", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ typeId: TYPE_ID, eventId: EVENT_ID }),
    });
    expect(asMemberRes.status).toBe(404);
    expect(reserveEventBikeMock).not.toHaveBeenCalled();

    asAdmin();
    reserveEventBikeMock.mockResolvedValueOnce({ id: "rental-d", status: "pending_payment", depositAmount: null });
    expect((await interest({ memberId: MEMBER_ID, typeId: TYPE_ID, eventId: EVENT_ID })).status).toBe(201);
  });

  it("lists only published events in a member's EVENT_REQUIRED on interest", async () => {
    const draft = { ...event, id: "44444444-4444-4444-8444-444444444444", status: "draft", endDate: null };
    resolveEventScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [{ ...event, endDate: null }, draft],
    });
    const memberRequest = (path: string, body: Record<string, unknown>) =>
      bikesRouter.request(path, {
        method: "POST",
        headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    const res = await memberRequest("/members/bikes/interest", { typeId: TYPE_ID, year: 2027 });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { details: { candidates: { id: string }[] } };
    expect(body.details.candidates.map((candidate) => candidate.id)).toEqual([EVENT_ID]);
    expect(registerBikeInterestMock).not.toHaveBeenCalled();
  });

  it("keeps the annual path for a year with no event", async () => {
    assignBikeMock.mockResolvedValueOnce({ rentalId: "rental-a" });
    expect((await assign({ memberId: MEMBER_ID, year: 2025 })).status).toBe(200);
    expect(assignBikeMock).toHaveBeenCalledWith({
      orgId: ORG,
      bikeId: BIKE_ID,
      memberId: MEMBER_ID,
      year: 2025,
      assignedByProfileId: SELF_PROFILE_ID,
    });
  });
});
