import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listProfilesMock = vi.fn();
const listShiftsMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listProfiles: listProfilesMock,
    listShifts: listShiftsMock,
  };
});

const { exportRouter } = await import("../export");
const { errorHandler } = await import("../../../middleware/error-handler");

exportRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["export:read"],
    plan: "free",
  });
});

describe("GET /export/members", () => {
  it("lists member export rows scoped to the key's org", async () => {
    listProfilesMock.mockResolvedValueOnce([
      {
        id: "33333333-3333-4333-8333-333333333333",
        orgId: ORG,
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        role: "member",
        status: "active",
        playaName: "Spark",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    const res = await exportRouter.request("/export/members?status=active", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ firstName: string; orgId: string }> };
    expect(body.data[0].firstName).toBe("Ada");
    expect(body.data[0].orgId).toBe(ORG);
    expect(listProfilesMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ status: "active", limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks export:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await exportRouter.request("/export/members", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listProfilesMock).not.toHaveBeenCalled();
  });
});

describe("GET /export/shifts", () => {
  it("lists shift export rows scoped to the key's org", async () => {
    listShiftsMock.mockResolvedValueOnce([
      {
        id: "33333333-3333-4333-8333-333333333333",
        orgId: ORG,
        year: 2026,
        shiftDate: "2026-08-20",
        startTime: "09:00",
        endTime: "12:00",
        maxSlots: 4,
        isPublished: true,
        shiftType: { id: "t1", name: "Kitchen", description: null },
        shiftSignups: [
          { id: "s1", userId: "u1", status: "confirmed", role: "lead", canceledAt: null, waitlistedAt: null },
        ],
      },
    ]);
    const res = await exportRouter.request("/export/shifts?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ shiftTypeName: string; signupCount: number; orgId: string }> };
    expect(body.data[0].shiftTypeName).toBe("Kitchen");
    expect(body.data[0].signupCount).toBe(1);
    expect(body.data[0].orgId).toBe(ORG);
    expect(listShiftsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ year: 2026, limit: 51, offset: 0 }));
  });

  it("counts only occupying signups (excludes canceled and waitlisted)", async () => {
    listShiftsMock.mockResolvedValueOnce([
      {
        id: "33333333-3333-4333-8333-333333333333",
        orgId: ORG,
        year: 2026,
        shiftDate: "2026-08-20",
        startTime: "09:00",
        endTime: "12:00",
        maxSlots: 4,
        isPublished: true,
        shiftType: { id: "t1", name: "Kitchen", description: null },
        shiftSignups: [
          { id: "s1", userId: "u1", status: "confirmed", role: "lead", canceledAt: null, waitlistedAt: null },
          {
            id: "s2",
            userId: "u2",
            status: "confirmed",
            role: "volunteer",
            canceledAt: "2026-08-01T00:00:00.000Z",
            waitlistedAt: null,
          },
          {
            id: "s3",
            userId: "u3",
            status: "confirmed",
            role: "volunteer",
            canceledAt: null,
            waitlistedAt: "2026-08-01T00:00:00.000Z",
          },
        ],
      },
    ]);
    const res = await exportRouter.request("/export/shifts", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ signupCount: number }> };
    expect(body.data[0].signupCount).toBe(1);
  });

  it("returns 403 when the key lacks export:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await exportRouter.request("/export/shifts", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listShiftsMock).not.toHaveBeenCalled();
  });
});
