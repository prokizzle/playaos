import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listCheckinsMock = vi.fn();
const checkInMemberMock = vi.fn();
const checkOutMemberMock = vi.fn();
const getProfileByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listCheckins: listCheckinsMock,
    checkInMember: checkInMemberMock,
    checkOutMember: checkOutMemberMock,
    getProfileById: getProfileByIdMock,
  };
});

const { checkinsRouter } = await import("../checkins");
const { errorHandler } = await import("../../../middleware/error-handler");

checkinsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const CHECKIN_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };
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
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["checkins:read", "checkins:write"],
    plan: "free",
  });
  getProfileByIdMock.mockResolvedValue({ id: MEMBER_ID, orgId: ORG });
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
