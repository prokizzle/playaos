import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock the db package before importing the router: stub validateApiKey (so the
// apiKeyAuth middleware doesn't hit the DB) and every shelter query helper the
// router calls. Helpers return plain values/arrays, matching production.
const validateApiKeyMock = vi.fn();
const listSheltersMock = vi.fn();
const getShelterByIdMock = vi.fn();
const createShelterMock = vi.fn();
const updateShelterByIdMock = vi.fn();
const assignMemberToShelterMock = vi.fn();
const getShelterAssignmentMock = vi.fn();
const updateMemberShelterStatusMock = vi.fn();
const getProfileByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listShelters: listSheltersMock,
    getShelterById: getShelterByIdMock,
    createShelter: createShelterMock,
    updateShelterById: updateShelterByIdMock,
    assignMemberToShelter: assignMemberToShelterMock,
    getShelterAssignment: getShelterAssignmentMock,
    updateMemberShelterStatus: updateMemberShelterStatusMock,
    getProfileById: getProfileByIdMock,
  };
});

const { sheltersRouter } = await import("../shelters");
const { errorHandler } = await import("../../../middleware/error-handler");

sheltersRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const SHELTER_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
const ASSIGNMENT_ID = "55555555-5555-4555-8555-555555555555";

const AUTH_HEADER = { Authorization: "Bearer pk_live_test", "Content-Type": "application/json" };

function shelterRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SHELTER_ID,
    name: "Big Tent",
    shelterType: "tent",
    ownerUserId: MEMBER_ID,
    year: 2026,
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
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
  // Default: owner/member belongs to the org (cross-tenant guard passes).
  getProfileByIdMock.mockResolvedValue({ id: MEMBER_ID, orgId: ORG_ID });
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

describe("GET /shelters/:id", () => {
  it("returns a shelter", async () => {
    getShelterByIdMock.mockResolvedValue(shelterRow());
    const res = await sheltersRouter.request(`/shelters/${SHELTER_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe(SHELTER_ID);
    expect(getShelterByIdMock).toHaveBeenCalledWith(SHELTER_ID, ORG_ID);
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
    expect(updateShelterByIdMock).toHaveBeenCalledWith(SHELTER_ID, ORG_ID, expect.any(Object));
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
    expect(assignMemberToShelterMock).toHaveBeenCalledWith(ORG_ID, SHELTER_ID, MEMBER_ID);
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
    expect(getShelterAssignmentMock).toHaveBeenCalledWith(MEMBER_ID, ORG_ID);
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
    expect(updateMemberShelterStatusMock).toHaveBeenCalledWith(ORG_ID, MEMBER_ID, SHELTER_ID, "declined");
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
