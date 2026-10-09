import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listCheckinsMock = vi.fn();
const checkInMemberMock = vi.fn();
const checkOutMemberMock = vi.fn();
const getCheckinByIdMock = vi.fn();
const getProfileByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    getCheckinById: getCheckinByIdMock,
    listCheckins: listCheckinsMock,
    checkInMember: checkInMemberMock,
    checkOutMember: checkOutMemberMock,
    getProfileById: getProfileByIdMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { checkinsRouter } = await import("../checkins");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, asPendingAdmin, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import(
  "./member-token-helpers"
);

checkinsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const CHECKIN_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };
const JSON_HEADER = { ...AUTH_HEADER, "Content-Type": "application/json" };

function checkinRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CHECKIN_ID,
    orgId: ORG,
    userId: MEMBER_ID,
    checkedInAt: "2026-08-15T00:00:00Z",
    checkedOutAt: null,
    type: null,
    notes: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["checkins:read", "checkins:write"],
    plan: "free",
  });
  getProfileByIdMock.mockResolvedValue({ id: MEMBER_ID, orgId: ORG });
  // Default: the check-in row exists and belongs to MEMBER_ID (ownership guard on checkout).
  getCheckinByIdMock.mockResolvedValue(checkinRow());
});

describe("GET /checkins", () => {
  it("lists check-ins scoped to the key's org", async () => {
    listCheckinsMock.mockResolvedValueOnce([checkinRow()]);
    const res = await checkinsRouter.request("/checkins?activeOnly=true", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ id: string }> };
    expect(body.data[0].id).toBe(CHECKIN_ID);
    expect(listCheckinsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ activeOnly: true, limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks checkins:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await checkinsRouter.request("/checkins", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listCheckinsMock).not.toHaveBeenCalled();
  });
});

describe("POST /checkins", () => {
  it("checks a member in and returns 201", async () => {
    checkInMemberMock.mockResolvedValueOnce(checkinRow());
    const res = await checkinsRouter.request("/checkins", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(201);
    expect(checkInMemberMock).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, userId: MEMBER_ID }));
  });

  it("returns 404 when the member is not in this org (cross-tenant guard)", async () => {
    getProfileByIdMock.mockResolvedValueOnce(undefined);
    const res = await checkinsRouter.request("/checkins", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(404);
    expect(checkInMemberMock).not.toHaveBeenCalled();
  });

  it("returns 403 when the key lacks checkins:write", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: ["checkins:read"], plan: "free" });
    const res = await checkinsRouter.request("/checkins", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(403);
    expect(checkInMemberMock).not.toHaveBeenCalled();
  });
});

describe("POST /checkins/:id/checkout", () => {
  it("checks a member out", async () => {
    checkOutMemberMock.mockResolvedValueOnce(checkinRow({ checkedOutAt: "2026-08-15T01:00:00Z" }));
    const res = await checkinsRouter.request(`/checkins/${CHECKIN_ID}/checkout`, {
      method: "POST",
      headers: JSON_HEADER,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { checkedOutAt: string | null };
    expect(body.checkedOutAt).toBe("2026-08-15T01:00:00Z");
    expect(checkOutMemberMock).toHaveBeenCalledWith(CHECKIN_ID, ORG);
  });

  it("returns 404 when there's no active check-in with that id", async () => {
    checkOutMemberMock.mockResolvedValueOnce(undefined);
    const res = await checkinsRouter.request(`/checkins/${CHECKIN_ID}/checkout`, {
      method: "POST",
      headers: JSON_HEADER,
    });
    expect(res.status).toBe(404);
  });
});

describe("member scoping (PLA-1195)", () => {
  it.each([
    ["GET", "/checkins", undefined],
    ["POST", "/checkins", JSON.stringify({ memberId: MEMBER_ID })],
    ["POST", `/checkins/${CHECKIN_ID}/checkout`, undefined],
  ])("%s %s returns 401 with an org key but no member token", async (method, path, body) => {
    const res = await checkinsRouter.request(path, {
      method,
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body,
    });
    expect(res.status).toBe(401);
    expect(listCheckinsMock).not.toHaveBeenCalled();
    expect(checkInMemberMock).not.toHaveBeenCalled();
    expect(checkOutMemberMock).not.toHaveBeenCalled();
  });

  it("pins a non-admin member's list to their own rows", async () => {
    listCheckinsMock.mockResolvedValue([]);
    await checkinsRouter.request("/checkins", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(listCheckinsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ userId: SELF_PROFILE_ID }));
  });

  it("lets a non-admin member check themselves in, but not someone else", async () => {
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG });
    checkInMemberMock.mockResolvedValueOnce(checkinRow({ userId: SELF_PROFILE_ID }));
    const self = await checkinsRouter.request("/checkins", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: SELF_PROFILE_ID }),
    });
    expect(self.status).toBe(201);
    expect(checkInMemberMock).toHaveBeenCalledWith(expect.objectContaining({ userId: SELF_PROFILE_ID }));

    const other = await checkinsRouter.request("/checkins", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: OTHER_PROFILE_ID }),
    });
    expect(other.status).toBe(403);
    expect(checkInMemberMock).toHaveBeenCalledTimes(1);
  });

  it("returns 404 and does not check out a row that belongs to someone else", async () => {
    getCheckinByIdMock.mockResolvedValueOnce(checkinRow({ userId: OTHER_PROFILE_ID }));
    const res = await checkinsRouter.request(`/checkins/${CHECKIN_ID}/checkout`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(404);
    expect(checkOutMemberMock).not.toHaveBeenCalled();
  });

  it("403 when a non-active admin checks in another member", async () => {
    const res = await checkinsRouter.request("/checkins", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asPendingAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: OTHER_PROFILE_ID }),
    });
    expect(res.status).toBe(403);
    expect(checkInMemberMock).not.toHaveBeenCalled();
  });
});

describe("omitted memberId on POST /checkins (PLA-1195)", () => {
  it("checks in the acting member when memberId is omitted", async () => {
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG });
    checkInMemberMock.mockResolvedValueOnce(checkinRow({ userId: SELF_PROFILE_ID }));
    const res = await checkinsRouter.request("/checkins", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(201);
    expect(checkInMemberMock).toHaveBeenCalledWith(expect.objectContaining({ userId: SELF_PROFILE_ID }));
  });

  it("returns 400 when an admin omits memberId", async () => {
    const res = await checkinsRouter.request("/checkins", { method: "POST", headers: JSON_HEADER, body: "{}" });
    expect(res.status).toBe(400);
    expect(checkInMemberMock).not.toHaveBeenCalled();
  });
});
