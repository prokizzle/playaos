import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock the db package before importing the router: stub validateApiKey (so the
// apiKeyAuth middleware doesn't hit the DB) and every shelter query helper the
// router calls. Helpers return plain values/arrays, matching production.
const validateApiKeyMock = vi.fn();
const listSheltersMock = vi.fn();
const listAdminSheltersMock = vi.fn();
const getShelterByIdMock = vi.fn();
const createShelterMock = vi.fn();
const updateShelterByIdMock = vi.fn();
const assignMemberToShelterMock = vi.fn();
const getShelterAssignmentMock = vi.fn();
const updateMemberShelterStatusMock = vi.fn();
const getProfileByIdMock = vi.fn();
const isEventShelterEligibleMock = vi.fn();
const resolveEventScopeMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    listShelters: listSheltersMock,
    listAdminShelters: listAdminSheltersMock,
    getShelterById: getShelterByIdMock,
    createShelter: createShelterMock,
    updateShelterById: updateShelterByIdMock,
    assignMemberToShelter: assignMemberToShelterMock,
    getShelterAssignment: getShelterAssignmentMock,
    updateMemberShelterStatus: updateMemberShelterStatusMock,
    getProfileById: getProfileByIdMock,
    isEventShelterEligible: isEventShelterEligibleMock,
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

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const findShelterInYearMock = vi.fn();
const findAssignmentInYearMock = vi.fn();
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { shelters: { findFirst: (...a: unknown[]) => findShelterInYearMock(...a) } },
    select: () => ({
      from: () => ({
        innerJoin: () => ({ where: () => ({ limit: () => findAssignmentInYearMock() }) }),
      }),
    }),
  },
}));

const joinShelterMock = vi.fn();
const inviteToShelterMock = vi.fn();
const leaveShelterMock = vi.fn();
const respondToInviteMock = vi.fn();
// The REST create goes through the in-transaction checked writer (playa-0i3qp.11.2.43); its lock
// order is pinned in portal-data. Here it stands in for the db insert.
vi.mock("@playa-os/portal-data/shelters/create-checked", () => ({
  createShelterChecked: (...args: unknown[]) => createShelterMock(...args),
}));
vi.mock("@playa-os/portal-data/shelters/membership", () => ({
  joinShelter: (...a: unknown[]) => joinShelterMock(...a),
  inviteToShelter: (...a: unknown[]) => inviteToShelterMock(...a),
  leaveShelter: (...a: unknown[]) => leaveShelterMock(...a),
  respondToInvite: (...a: unknown[]) => respondToInviteMock(...a),
}));

// The in-transaction wrappers (shelters/api-writes) forward to the db mocks, so the db-level
// assertions below still see each call. A test overrides one to throw the domain refusal.
const apiWritesMocks = vi.hoisted(() => ({ refuse: vi.fn() }));
vi.mock("@playa-os/portal-data/shelters/api-writes", () => ({
  updateShelterFields: async (orgId: string, id: string, data: unknown, scope: unknown) => {
    await apiWritesMocks.refuse();
    return updateShelterByIdMock(id, orgId, data, scope);
  },
  assignMemberToShelterChecked: async (orgId: string, shelterId: string, memberId: string, scope: unknown) => {
    await apiWritesMocks.refuse();
    return assignMemberToShelterMock(orgId, shelterId, memberId, scope);
  },
  updateMemberShelterStatusChecked: async (
    orgId: string,
    memberId: string,
    shelterId: string,
    status: unknown,
    scope: unknown,
  ) => {
    await apiWritesMocks.refuse();
    return updateMemberShelterStatusMock(orgId, memberId, shelterId, status, scope);
  },
}));

const { sheltersRouter } = await import("../shelters");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asInactiveAdmin, asMember, asPendingAdmin, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } =
  await import("./member-token-helpers");
const { encodeCursor } = await import("../../../lib/cursor");

sheltersRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const SHELTER_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
const ASSIGNMENT_ID = "55555555-5555-4555-8555-555555555555";
const EVENT_ID = "abababab-abab-4bab-8bab-abababababab";
const OTHER_EVENT_ID = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd";
const event = {
  id: EVENT_ID,
  name: "Burn 2027",
  slug: "burn-2027",
  startDate: "2027-08-29",
  endDate: null,
  status: "published",
};

// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };

function shelterRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SHELTER_ID,
    name: "Big Tent",
    shelterType: "tent",
    ownerUserId: MEMBER_ID,
    year: 2026,
    eventId: null,
    maxOccupants: 4,
    rvLengthFt: null,
    rvAmperage: null,
    shelterLengthFt: null,
    shelterWidthFt: null,
    shelterHeightFt: null,
    needsPower: false,
    needsPumping: false,
    shelterDescription: null,
    mapX: null,
    mapY: null,
    orgId: ORG_ID,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function assignmentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ASSIGNMENT_ID,
    shelterId: SHELTER_ID,
    userId: MEMBER_ID,
    isOwner: false,
    status: "confirmed",
    orgId: ORG_ID,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
  // Default: owner/member belongs to the org (cross-tenant guard passes).
  getProfileByIdMock.mockResolvedValue({ id: MEMBER_ID, orgId: ORG_ID });
  isEventShelterEligibleMock.mockResolvedValue(true);
  resolveEventScopeMock.mockReset();
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
});

describe("GET /shelters", () => {
  it("lists shelters scoped to the key's org", async () => {
    listSheltersMock.mockResolvedValue([shelterRow()]);
    const res = await sheltersRouter.request("/shelters", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0].id).toBe(SHELTER_ID);
    // org-scoping: the helper is always called with the key's orgId.
    expect(listSheltersMock).toHaveBeenCalledWith(ORG_ID, expect.any(Object));
  });

  it("returns 403 when the key lacks members:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: "k", scopes: [], plan: "free" });
    const res = await sheltersRouter.request("/shelters", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("GET /shelters/admin", () => {
  it("requires a supported camp year", async () => {
    for (const path of [
      "/shelters/admin",
      "/shelters/admin?year=",
      "/shelters/admin?year=1999",
      "/shelters/admin?year=2201",
    ]) {
      const res = await sheltersRouter.request(path, { headers: AUTH_HEADER });
      expect(res.status).toBe(400);
    }
    expect(listAdminSheltersMock).not.toHaveBeenCalled();
  });

  it("returns cursor-paginated shelter rows with assigned-member projection", async () => {
    listAdminSheltersMock.mockResolvedValue([
      {
        ...shelterRow(),
        ownerName: "Owner",
        members: [
          {
            id: ASSIGNMENT_ID,
            shelterId: SHELTER_ID,
            userId: MEMBER_ID,
            isOwner: true,
            status: "confirmed",
            member: { id: MEMBER_ID, name: "Member" },
          },
        ],
      },
    ]);
    const cursor = encodeCursor(20);
    const res = await sheltersRouter.request(`/shelters/admin?year=2026&limit=20&cursor=${cursor}`, {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      data: [{ ownerName: "Owner", members: [{ member: { id: MEMBER_ID, name: "Member" } }] }],
      nextCursor: null,
    });
    expect(listAdminSheltersMock).toHaveBeenCalledWith(ORG_ID, {
      year: 2026,
      eventId: undefined,
      limit: 21,
      offset: 20,
    });
  });

  it("requires members:read and an active admin member token", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: "k", scopes: [], plan: "free" });
    const missingScope = await sheltersRouter.request("/shelters/admin?year=2026", { headers: AUTH_HEADER });
    expect(missingScope.status).toBe(403);

    asMember();
    const member = await sheltersRouter.request("/shelters/admin?year=2026", { headers: AUTH_HEADER });
    expect(member.status).toBe(403);
    asInactiveAdmin();
    const inactiveAdmin = await sheltersRouter.request("/shelters/admin?year=2026", { headers: AUTH_HEADER });
    expect(inactiveAdmin.status).toBe(403);
    expect(listAdminSheltersMock).not.toHaveBeenCalled();
  });
});

describe("GET /shelters/:id", () => {
  it("returns a shelter", async () => {
    getShelterByIdMock.mockResolvedValue(shelterRow());
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe(SHELTER_ID);
    expect(getShelterByIdMock).toHaveBeenCalledWith(SHELTER_ID, ORG_ID, {});
  });

  it("returns 404 when the shelter is not in the org", async () => {
    getShelterByIdMock.mockResolvedValue(undefined);
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});

describe("POST /shelters", () => {
  it("creates a shelter and returns 201", async () => {
    createShelterMock.mockResolvedValue(shelterRow());
    const res = await sheltersRouter.request("/shelters", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ ownerUserId: MEMBER_ID, shelterType: "tent", year: 2026, name: "Big Tent" }),
    });
    expect(res.status).toBe(201);
    expect(createShelterMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ shelterType: "tent" }));
  });

  it("returns 404 when the owner is not in this org (cross-tenant guard)", async () => {
    getProfileByIdMock.mockResolvedValueOnce(undefined);
    const res = await sheltersRouter.request("/shelters", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ ownerUserId: MEMBER_ID, shelterType: "tent", year: 2026 }),
    });
    expect(res.status).toBe(404);
    expect(createShelterMock).not.toHaveBeenCalled();
  });

  it("answers 404 NOT_FOUND, not 500, when the owner is gone by the in-transaction lock (playa-0i3qp.11.2.43)", async () => {
    const { NotFoundError: DomainNotFoundError } = await import("@playa-os/portal-infra/errors/errors");
    createShelterMock.mockRejectedValueOnce(new DomainNotFoundError("Owner", MEMBER_ID));
    const res = await sheltersRouter.request("/shelters", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ ownerUserId: MEMBER_ID, shelterType: "tent", year: 2026 }),
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: `Owner not found: ${MEMBER_ID}`, code: "NOT_FOUND" });
  });

  it("returns 403 when the key lacks members:write", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: "k", scopes: ["members:read"], plan: "free" });
    const res = await sheltersRouter.request("/shelters", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ ownerUserId: MEMBER_ID, shelterType: "tent", year: 2026 }),
    });
    expect(res.status).toBe(403);
  });

  it("returns 400 for an invalid shelter type", async () => {
    const res = await sheltersRouter.request("/shelters", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ ownerUserId: MEMBER_ID, shelterType: "igloo", year: 2026 }),
    });
    expect(res.status).toBe(400);
  });
});

describe("PATCH /shelters/:id", () => {
  it("updates a shelter", async () => {
    updateShelterByIdMock.mockResolvedValue(shelterRow({ name: "Renamed" }));
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ name: "Renamed" }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).name).toBe("Renamed");
    expect(updateShelterByIdMock).toHaveBeenCalledWith(SHELTER_ID, ORG_ID, expect.any(Object), {});
  });

  it("reports a refine failure's message when the body carries only scope params", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ eventId: EVENT_ID }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("At least one field is required");
    expect(updateShelterByIdMock).not.toHaveBeenCalled();
  });

  it("returns 404 when the shelter is not in the org", async () => {
    updateShelterByIdMock.mockResolvedValue(undefined);
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ name: "Renamed" }),
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /shelters/:id/assign", () => {
  it("assigns a member and returns 201", async () => {
    assignMemberToShelterMock.mockResolvedValue({
      conflict: false,
      notFound: false,
      memberNotFound: false,
      assignment: assignmentRow(),
    });
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(201);
    expect((await res.json()).userId).toBe(MEMBER_ID);
    expect(assignMemberToShelterMock).toHaveBeenCalledWith(ORG_ID, SHELTER_ID, MEMBER_ID, {});
  });

  it("returns 404 when the shelter is not in the org", async () => {
    assignMemberToShelterMock.mockResolvedValue({
      conflict: false,
      notFound: true,
      memberNotFound: false,
      assignment: undefined,
    });
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 404 when the member is not in the org (cross-tenant guard)", async () => {
    assignMemberToShelterMock.mockResolvedValue({
      conflict: false,
      notFound: false,
      memberNotFound: true,
      assignment: undefined,
    });
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 409 when the member is already assigned", async () => {
    assignMemberToShelterMock.mockResolvedValue({
      conflict: true,
      notFound: false,
      memberNotFound: false,
      assignment: undefined,
    });
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(409);
  });
});

describe("GET /members/:memberId/shelter", () => {
  it("returns the member's assignment", async () => {
    getShelterAssignmentMock.mockResolvedValue(assignmentRow());
    const res = await sheltersRouter.request(`/members/${MEMBER_ID}/shelter`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe(ASSIGNMENT_ID);
    expect(getShelterAssignmentMock).toHaveBeenCalledWith(MEMBER_ID, ORG_ID, {});
  });

  it("returns 404 when the member has no assignment", async () => {
    getShelterAssignmentMock.mockResolvedValue(undefined);
    const res = await sheltersRouter.request(`/members/${MEMBER_ID}/shelter`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});

describe("PATCH /members/:memberId/shelter", () => {
  it("updates the member's assignment status", async () => {
    updateMemberShelterStatusMock.mockResolvedValue(assignmentRow({ status: "declined" }));
    const res = await sheltersRouter.request(`/members/${MEMBER_ID}/shelter`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ shelterId: SHELTER_ID, status: "declined" }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("declined");
    // The target assignment is identified by (memberId, shelterId) so only that
    // one row is updated, not every assignment the member holds.
    expect(updateMemberShelterStatusMock).toHaveBeenCalledWith(ORG_ID, MEMBER_ID, SHELTER_ID, "declined", {});
  });

  it("returns 404 when the member has no matching assignment", async () => {
    updateMemberShelterStatusMock.mockResolvedValue(undefined);
    const res = await sheltersRouter.request(`/members/${MEMBER_ID}/shelter`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ shelterId: SHELTER_ID, status: "declined" }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 400 for an invalid status value", async () => {
    const res = await sheltersRouter.request(`/members/${MEMBER_ID}/shelter`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ shelterId: SHELTER_ID, status: "bogus" }),
    });
    expect(res.status).toBe(400);
  });

  it("returns 400 when shelterId is missing", async () => {
    const res = await sheltersRouter.request(`/members/${MEMBER_ID}/shelter`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ status: "declined" }),
    });
    expect(res.status).toBe(400);
  });
});

describe("member scoping (PLA-1195)", () => {
  it("GET /shelters stays org-level: an org key alone is enough", async () => {
    listSheltersMock.mockResolvedValueOnce([]);
    const res = await sheltersRouter.request("/shelters", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
  });

  it.each([
    ["POST", `/shelters/${SHELTER_ID}/assign`, JSON.stringify({ memberId: MEMBER_ID })],
    ["GET", `/members/${MEMBER_ID}/shelter`, undefined],
    ["PATCH", `/members/${MEMBER_ID}/shelter`, JSON.stringify({ shelterId: SHELTER_ID, status: "confirmed" })],
  ])("%s %s returns 401 with an org key but no member token", async (method, path, body) => {
    const res = await sheltersRouter.request(path, {
      method,
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body,
    });
    expect(res.status).toBe(401);
    expect(assignMemberToShelterMock).not.toHaveBeenCalled();
    expect(getShelterAssignmentMock).not.toHaveBeenCalled();
    expect(updateMemberShelterStatusMock).not.toHaveBeenCalled();
  });

  it("returns 403 when a non-admin member assigns someone else", async () => {
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: OTHER_PROFILE_ID }),
    });
    expect(res.status).toBe(403);
    expect(assignMemberToShelterMock).not.toHaveBeenCalled();
  });

  it("reads a non-admin member's own assignment, and 403s for someone else's", async () => {
    getShelterAssignmentMock.mockResolvedValueOnce(assignmentRow({ userId: SELF_PROFILE_ID }));
    const own = await sheltersRouter.request(`/members/${SELF_PROFILE_ID}/shelter`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(own.status).toBe(200);
    expect(getShelterAssignmentMock).toHaveBeenCalledWith(SELF_PROFILE_ID, ORG_ID, {});

    const other = await sheltersRouter.request(`/members/${OTHER_PROFILE_ID}/shelter`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(other.status).toBe(403);
    expect(getShelterAssignmentMock).toHaveBeenCalledTimes(1);
  });
});

describe('"me" and omitted memberId on shelter endpoints (PLA-1195)', () => {
  it("GET /members/me/shelter resolves to the acting member", async () => {
    getShelterAssignmentMock.mockResolvedValueOnce(assignmentRow({ userId: SELF_PROFILE_ID }));
    const res = await sheltersRouter.request("/members/me/shelter", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(res.status).toBe(200);
    expect(getShelterAssignmentMock).toHaveBeenCalledWith(SELF_PROFILE_ID, ORG_ID, {});
  });

  it("assigns the acting member when memberId is omitted, 400 for an admin", async () => {
    assignMemberToShelterMock.mockResolvedValue({
      conflict: false,
      notFound: false,
      memberNotFound: false,
      assignment: assignmentRow({ userId: SELF_PROFILE_ID }),
    });
    const self = await sheltersRouter.request(`/shelters/${SHELTER_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(self.status).toBe(201);
    expect(assignMemberToShelterMock).toHaveBeenCalledWith(ORG_ID, SHELTER_ID, SELF_PROFILE_ID, {});

    asAdmin();
    const admin = await sheltersRouter.request(`/shelters/${SHELTER_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({}),
    });
    expect(admin.status).toBe(400);
    expect(assignMemberToShelterMock).toHaveBeenCalledTimes(1);
  });
});

describe("shelter social flow (PLA-1260)", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({
      orgId: "org-1",
      keyId: "k",
      scopes: ["members:read", "members:write"],
      plan: "free",
    });
    joinShelterMock.mockResolvedValue({ ok: true, value: { id: ASSIGNMENT_ID } });
    inviteToShelterMock.mockResolvedValue({ ok: true, value: { id: ASSIGNMENT_ID } });
    leaveShelterMock.mockResolvedValue({ ok: true, value: { id: ASSIGNMENT_ID } });
    respondToInviteMock.mockResolvedValue({ ok: true, value: { id: ASSIGNMENT_ID, status: "confirmed" } });
  });

  it("POST /shelters/{id}/join requests to join", async () => {
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}/join`, {
      method: "POST",
      headers: { Authorization: "Bearer pk_live_test", ...asMember() },
    });
    expect(res.status).toBe(201);
  });

  it("POST /shelters/{id}/join returns 409 at capacity", async () => {
    joinShelterMock.mockResolvedValue({ ok: false, code: "conflict", error: "Shelter is at capacity" });
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}/join`, {
      method: "POST",
      headers: { Authorization: "Bearer pk_live_test", ...asMember() },
    });
    expect(res.status).toBe(409);
  });

  it("POST /shelters/{id}/join answers 403 EVENT_READ_ONLY when the event is archived (playa-0i3qp.11.2.33)", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    joinShelterMock.mockResolvedValue({ ok: false, code: "read_only", error: "This event is archived and read-only" });
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}/join?eventId=${EVENT_ID}`, {
      method: "POST",
      headers: { Authorization: "Bearer pk_live_test", ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
  });

  it("POST /shelters/{id}/invites invites a member", async () => {
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}/invites`, {
      method: "POST",
      headers: { Authorization: "Bearer pk_live_test", ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ inviteeUserId: "77777777-7777-4777-8777-777777777777" }),
    });
    expect(res.status).toBe(201);
  });

  it("POST /shelters/{id}/invites returns 403 for a non-owner", async () => {
    inviteToShelterMock.mockResolvedValue({ ok: false, code: "forbidden", error: "Only the shelter owner" });
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}/invites`, {
      method: "POST",
      headers: { Authorization: "Bearer pk_live_test", ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ inviteeUserId: "77777777-7777-4777-8777-777777777777" }),
    });
    expect(res.status).toBe(403);
  });

  it("DELETE /shelter-assignments/{id} leaves", async () => {
    const res = await sheltersRouter.request(`/shelter-assignments/${ASSIGNMENT_ID}`, {
      method: "DELETE",
      headers: { Authorization: "Bearer pk_live_test", ...asMember() },
    });
    expect(res.status).toBe(200);
  });

  it("PUT /shelter-assignments/{id}/response responds", async () => {
    respondToInviteMock.mockResolvedValue({ ok: true, value: { id: ASSIGNMENT_ID, status: "declined" } });
    const res = await sheltersRouter.request(`/shelter-assignments/${ASSIGNMENT_ID}/response`, {
      method: "PUT",
      headers: { Authorization: "Bearer pk_live_test", ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ accept: false }),
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { status: string }).status).toBe("declined");
  });

  it("returns 401 without a member token", async () => {
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}/join`, {
      method: "POST",
      headers: { Authorization: "Bearer pk_live_test" },
    });
    expect(res.status).toBe(401);
  });
});

describe("shelter event scope (ADR-132)", () => {
  it("lists an explicit event's admin shelters and never mixes in another event's rows", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    listAdminSheltersMock.mockResolvedValue([]);
    const res = await sheltersRouter.request(`/shelters/admin?eventId=${EVENT_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listAdminSheltersMock).toHaveBeenCalledWith(ORG_ID, {
      year: 2027,
      eventId: EVENT_ID,
      limit: 51,
      offset: 0,
    });
  });

  it("requires year or eventId on the admin projection", async () => {
    const res = await sheltersRouter.request("/shelters/admin", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(listAdminSheltersMock).not.toHaveBeenCalled();
  });

  it("resolves an unambiguous year to its single event", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    listSheltersMock.mockResolvedValue([shelterRow({ year: 2027, eventId: EVENT_ID })]);
    const res = await sheltersRouter.request("/shelters?year=2027", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listSheltersMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ year: 2027, eventId: EVENT_ID }));
    expect((await res.json())[0].eventId).toBe(EVENT_ID);
  });

  it("returns 409 EVENT_REQUIRED when a year matches two events", async () => {
    const second = { ...event, id: OTHER_EVENT_ID, slug: "regional-2027" };
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event, second] });
    const res = await sheltersRouter.request("/shelters/admin?year=2027", { headers: AUTH_HEADER });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("EVENT_REQUIRED");
    expect(body.details.candidates.map((c: { id: string }) => c.id)).toEqual([EVENT_ID, OTHER_EVENT_ID]);
    expect(listAdminSheltersMock).not.toHaveBeenCalled();
  });

  it("returns 404 for an event outside the organization", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}?eventId=${EVENT_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
    expect(getShelterByIdMock).not.toHaveBeenCalled();
  });

  it("creates an event shelter only for an eligible participant owner", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    createShelterMock.mockResolvedValue(shelterRow({ year: 2027, eventId: EVENT_ID }));
    const created = await sheltersRouter.request("/shelters", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ ownerUserId: MEMBER_ID, shelterType: "tent", eventId: EVENT_ID }),
    });
    expect(created.status).toBe(201);
    expect(createShelterMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ year: 2027, eventId: EVENT_ID, ownerUserId: MEMBER_ID }),
    );

    isEventShelterEligibleMock.mockResolvedValue(false);
    createShelterMock.mockClear();
    const refused = await sheltersRouter.request("/shelters", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ ownerUserId: MEMBER_ID, shelterType: "tent", eventId: EVENT_ID }),
    });
    expect(refused.status).toBe(404);
    expect(createShelterMock).not.toHaveBeenCalled();
  });

  it("refuses an event shelter owned by a declined participant", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    // A declined or cancelled participation, or one in an unpublished event, is not eligible.
    isEventShelterEligibleMock.mockResolvedValue(false);
    const res = await sheltersRouter.request("/shelters", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ ownerUserId: MEMBER_ID, shelterType: "tent", eventId: EVENT_ID }),
    });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Owner is not a confirmed, attending participant of this event");
    expect(isEventShelterEligibleMock).toHaveBeenCalledWith(ORG_ID, EVENT_ID, MEMBER_ID);
    expect(createShelterMock).not.toHaveBeenCalled();
  });

  it("passes the event to id-keyed shelter and assignment calls", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    getShelterByIdMock.mockResolvedValue(shelterRow({ year: 2027, eventId: EVENT_ID }));
    await sheltersRouter.request(`/shelters/${SHELTER_ID}?eventId=${EVENT_ID}`, { headers: AUTH_HEADER });
    expect(getShelterByIdMock).toHaveBeenCalledWith(SHELTER_ID, ORG_ID, { year: 2027, eventId: EVENT_ID });

    assignMemberToShelterMock.mockResolvedValue({ assignment: assignmentRow() });
    await sheltersRouter.request(`/shelters/${SHELTER_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID, eventId: EVENT_ID }),
    });
    expect(assignMemberToShelterMock).toHaveBeenCalledWith(ORG_ID, SHELTER_ID, MEMBER_ID, { eventId: EVENT_ID });

    getShelterAssignmentMock.mockResolvedValue(assignmentRow());
    await sheltersRouter.request(`/members/${MEMBER_ID}/shelter?eventId=${EVENT_ID}`, { headers: AUTH_HEADER });
    expect(getShelterAssignmentMock).toHaveBeenCalledWith(MEMBER_ID, ORG_ID, { eventId: EVENT_ID });
  });

  it("reaches an undated event by eventId alone on identity-only operations", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    getShelterAssignmentMock.mockResolvedValue(assignmentRow());
    const res = await sheltersRouter.request(`/members/${MEMBER_ID}/shelter?eventId=${EVENT_ID}`, {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    expect(getShelterAssignmentMock).toHaveBeenCalledWith(MEMBER_ID, ORG_ID, { eventId: EVENT_ID });
  });

  it("keeps an annual year on member reads so another year's assignment never matches", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "annual", year: 2025 });
    getShelterAssignmentMock.mockResolvedValue(assignmentRow());
    await sheltersRouter.request(`/members/${MEMBER_ID}/shelter?year=2025`, { headers: AUTH_HEADER });
    expect(getShelterAssignmentMock).toHaveBeenCalledWith(MEMBER_ID, ORG_ID, { year: 2025 });
  });

  it("refuses an occupied status for an ineligible member of an event shelter, but allows a decline", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    isEventShelterEligibleMock.mockResolvedValue(false);
    const patch = (status: string) =>
      sheltersRouter.request(`/members/${MEMBER_ID}/shelter`, {
        method: "PATCH",
        headers: AUTH_HEADER,
        body: JSON.stringify({ shelterId: SHELTER_ID, status, eventId: EVENT_ID }),
      });
    expect((await patch("confirmed")).status).toBe(404);
    expect(updateMemberShelterStatusMock).not.toHaveBeenCalled();

    updateMemberShelterStatusMock.mockResolvedValue(assignmentRow({ status: "declined" }));
    expect((await patch("declined")).status).toBe(200);
    expect(updateMemberShelterStatusMock).toHaveBeenCalledWith(ORG_ID, MEMBER_ID, SHELTER_ID, "declined", {
      eventId: EVENT_ID,
    });
  });

  it("404s a join or leave whose annual year is not the target shelter's", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "annual", year: 2028 });
    findShelterInYearMock.mockResolvedValue(undefined);
    const join = await sheltersRouter.request(`/shelters/${SHELTER_ID}/join?year=2028`, {
      method: "POST",
      headers: AUTH_HEADER,
    });
    expect(join.status).toBe(404);
    expect(joinShelterMock).not.toHaveBeenCalled();

    findAssignmentInYearMock.mockResolvedValue([]);
    const leave = await sheltersRouter.request(`/shelter-assignments/${ASSIGNMENT_ID}?year=2028`, {
      method: "DELETE",
      headers: AUTH_HEADER,
    });
    expect(leave.status).toBe(404);
    expect(leaveShelterMock).not.toHaveBeenCalled();
  });

  it("rejects a year that disagrees with the eventId with 400", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_ID, year: 2026 });
    const res = await sheltersRouter.request(`/shelters?eventId=${EVENT_ID}&year=2026`, { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(listSheltersMock).not.toHaveBeenCalled();
  });
});

describe("archived events are read-only on shelter writes (ADR-132, playa-0i3qp.11.2.34)", () => {
  const archived = { ...event, status: "archived" };
  const writes: Array<[string, string, string, Record<string, unknown>?]> = [
    ["POST /shelters", "POST", "/shelters", { ownerUserId: MEMBER_ID, shelterType: "tent", eventId: EVENT_ID }],
    ["PATCH /shelters/{id}", "PATCH", `/shelters/${SHELTER_ID}`, { name: "Renamed", eventId: EVENT_ID }],
    [
      "POST /shelters/{id}/assign",
      "POST",
      `/shelters/${SHELTER_ID}/assign`,
      { memberId: MEMBER_ID, eventId: EVENT_ID },
    ],
    [
      "PATCH /members/{id}/shelter",
      "PATCH",
      `/members/${MEMBER_ID}/shelter`,
      { shelterId: SHELTER_ID, status: "confirmed", eventId: EVENT_ID },
    ],
    ["POST /shelters/{id}/join", "POST", `/shelters/${SHELTER_ID}/join?eventId=${EVENT_ID}`],
    [
      "POST /shelters/{id}/invites",
      "POST",
      `/shelters/${SHELTER_ID}/invites`,
      { inviteeUserId: OTHER_PROFILE_ID, eventId: EVENT_ID },
    ],
    ["DELETE /shelter-assignments/{id}", "DELETE", `/shelter-assignments/${ASSIGNMENT_ID}?eventId=${EVENT_ID}`],
    [
      "PUT /shelter-assignments/{id}/response",
      "PUT",
      `/shelter-assignments/${ASSIGNMENT_ID}/response`,
      { accept: true, eventId: EVENT_ID },
    ],
  ];

  beforeEach(() => {
    apiWritesMocks.refuse.mockReset().mockResolvedValue(undefined);
  });

  it.each(writes)(
    "%s answers 403 EVENT_READ_ONLY for an archived event before any write",
    async (_name, method, path, body) => {
      // Arrange
      resolveEventScopeMock.mockResolvedValue({ status: "event", event: archived });

      // Act
      const res = await sheltersRouter.request(path, {
        method,
        headers: AUTH_HEADER,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

      // Assert
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
      for (const write of [
        createShelterMock,
        updateShelterByIdMock,
        assignMemberToShelterMock,
        updateMemberShelterStatusMock,
      ]) {
        expect(write).not.toHaveBeenCalled();
      }
      for (const write of [joinShelterMock, inviteToShelterMock, leaveShelterMock, respondToInviteMock]) {
        expect(write).not.toHaveBeenCalled();
      }
    },
  );

  it("refuses a year-only write whose only events are archived, never moving it to annual rows (Q6)", async () => {
    // Arrange
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [archived] });

    // Act
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ name: "Renamed", year: 2027 }),
    });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(updateShelterByIdMock).not.toHaveBeenCalled();
  });

  it("maps the in-transaction refusal (an archive that lands after the fast-fail) to 403 EVENT_READ_ONLY", async () => {
    // Arrange
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
    apiWritesMocks.refuse.mockRejectedValue(new EventReadOnlyError(EVENT_ID));

    // Act
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID, eventId: EVENT_ID }),
    });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
    expect(assignMemberToShelterMock).not.toHaveBeenCalled();
  });

  it.each([
    ["PATCH /shelters/{id}", "PATCH", `/shelters/${SHELTER_ID}`, { name: "Renamed", eventId: EVENT_ID }],
    [
      "POST /shelters/{id}/assign",
      "POST",
      `/shelters/${SHELTER_ID}/assign`,
      { memberId: MEMBER_ID, eventId: EVENT_ID },
    ],
    [
      "PATCH /members/{id}/shelter",
      "PATCH",
      `/members/${MEMBER_ID}/shelter`,
      { shelterId: SHELTER_ID, status: "declined", eventId: EVENT_ID },
    ],
  ])("%s answers 404 when the in-transaction lock finds no row", async (_name, method, path, body) => {
    // Arrange: the checked writer's not-found result, returned without writing.
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    updateShelterByIdMock.mockResolvedValue(undefined);
    assignMemberToShelterMock.mockResolvedValue({
      conflict: false,
      notFound: true,
      memberNotFound: false,
      assignment: undefined,
    });
    updateMemberShelterStatusMock.mockResolvedValue(undefined);

    // Act
    const res = await sheltersRouter.request(path, { method, headers: AUTH_HEADER, body: JSON.stringify(body) });

    // Assert
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "NOT_FOUND" });
  });

  it("still writes on a published event", async () => {
    // Arrange
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    updateShelterByIdMock.mockResolvedValue(shelterRow({ name: "Renamed", eventId: EVENT_ID, year: 2027 }));

    // Act
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ name: "Renamed", eventId: EVENT_ID }),
    });

    // Assert
    expect(res.status).toBe(200);
    expect(updateShelterByIdMock).toHaveBeenCalledWith(
      SHELTER_ID,
      ORG_ID,
      { name: "Renamed" },
      {
        year: 2027,
        eventId: EVENT_ID,
      },
    );
  });
});

describe("member shelter identity routes hide draft events from non-admins (ADR-128, playa-0i3qp.11.127)", () => {
  const draft = { ...event, status: "draft" };
  const q = `?eventId=${EVENT_ID}`;
  const json = (body: Record<string, unknown>) => JSON.stringify({ ...body, eventId: EVENT_ID });
  const domainMocks = [
    assignMemberToShelterMock,
    getShelterAssignmentMock,
    updateMemberShelterStatusMock,
    joinShelterMock,
    inviteToShelterMock,
    leaveShelterMock,
    respondToInviteMock,
  ];
  it.each([
    ["POST /shelters/{id}/assign", "POST", `/shelters/${SHELTER_ID}/assign`, json({})],
    ["GET /members/me/shelter", "GET", `/members/me/shelter${q}`, undefined],
    ["PATCH /members/me/shelter", "PATCH", "/members/me/shelter", json({ shelterId: SHELTER_ID, status: "declined" })],
    ["POST /shelters/{id}/join", "POST", `/shelters/${SHELTER_ID}/join${q}`, undefined],
    ["POST /shelters/{id}/invites", "POST", `/shelters/${SHELTER_ID}/invites`, json({ inviteeUserId: MEMBER_ID })],
    ["DELETE /shelter-assignments/{id}", "DELETE", `/shelter-assignments/${ASSIGNMENT_ID}${q}`, undefined],
    [
      "PUT /shelter-assignments/{id}/response",
      "PUT",
      `/shelter-assignments/${ASSIGNMENT_ID}/response`,
      json({ accept: false }),
    ],
  ])(
    "%s answers a member's draft event like an unknown id, before the domain call",
    async (_name, method, path, body) => {
      resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
      const res = await sheltersRouter.request(path, {
        method,
        headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
        body,
      });
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ code: "NOT_FOUND" });
      for (const mock of domainMocks) expect(mock).not.toHaveBeenCalled();
      expect(isEventShelterEligibleMock).not.toHaveBeenCalled();
    },
  );
  it("treats an admin who is not active yet like a member", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    const res = await sheltersRouter.request(`/members/me/shelter${q}`, {
      headers: { ...ORG_KEY_ONLY, ...asPendingAdmin() },
    });
    expect(res.status).toBe(404);
    expect(getShelterAssignmentMock).not.toHaveBeenCalled();
  });
  it("still reads a draft event's assignment for an active admin", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    getShelterAssignmentMock.mockResolvedValue(assignmentRow());
    const res = await sheltersRouter.request(`/members/me/shelter${q}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(getShelterAssignmentMock).toHaveBeenCalledWith(expect.any(String), ORG_ID, { eventId: EVENT_ID });
  });
});
