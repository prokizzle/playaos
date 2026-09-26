import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const { transitionMock, getApplicationByIdMock } = vi.hoisted(() => ({
  transitionMock: vi.fn(),
  getApplicationByIdMock: vi.fn(),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    getProfileById: vi.fn().mockResolvedValue({ name: "Admin Ada" }),
    getApplicationById: getApplicationByIdMock,
  };
});

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

vi.mock("@playa-os/portal-data/applications/transition", () => ({
  transitionApplicationForOrg: transitionMock,
}));

vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { applicationsAdminRouter } = await import("../applications-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER } = await import("./member-token-helpers");

applicationsAdminRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const APP_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const ADMIN_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-4222-8222-222222222222",
    scopes: ["applications:read", "applications:write"],
    plan: "free",
  });
});

describe("PATCH /applications/:id (PLA-1203)", () => {
  it("returns 401 without a member token", async () => {
    const res = await applicationsAdminRouter.request(`/applications/${APP_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({ to: "approved" }),
    });
    expect(res.status).toBe(401);
    expect(transitionMock).not.toHaveBeenCalled();
  });

  it("returns 403 for a non-admin member", async () => {
    const res = await applicationsAdminRouter.request(`/applications/${APP_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ to: "approved" }),
    });
    expect(res.status).toBe(403);
    expect(transitionMock).not.toHaveBeenCalled();
  });

  it("transitions for an admin", async () => {
    transitionMock.mockResolvedValue({ ok: true, value: { applicationId: APP_ID, status: "approved" } });
    const res = await applicationsAdminRouter.request(`/applications/${APP_ID}`, {
      method: "PATCH",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ to: "approved" }),
    });
    expect(res.status).toBe(200);
    expect(transitionMock).toHaveBeenCalled();
  });
});

describe("GET /admin/applications/:id (PLA-1269)", () => {
  it("returns the admin shape with admin-only fields", async () => {
    getApplicationByIdMock.mockResolvedValue({
      id: APP_ID,
      userId: "user-1",
      orgId: ORG_ID,
      status: "approved",
      year: 2026,
      createdAt: null,
      updatedAt: null,
      tags: ["veteran"],
      referredByUserId: "ref-1",
      assignedInterviewerId: "interviewer-1",
      reviewedAt: "2026-05-02T00:00:00.000Z",
    });

    const res = await applicationsAdminRouter.request(`/admin/applications/${APP_ID}`, { headers: ADMIN_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tags).toEqual(["veteran"]);
    expect(body.referredByUserId).toBe("ref-1");
    expect(body.assignedInterviewerId).toBe("interviewer-1");
  });

  it("returns 403 for a non-admin member", async () => {
    const res = await applicationsAdminRouter.request(`/admin/applications/${APP_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(getApplicationByIdMock).not.toHaveBeenCalled();
  });

  it("returns 404 when the application does not exist", async () => {
    getApplicationByIdMock.mockResolvedValue(undefined);
    const res = await applicationsAdminRouter.request(`/admin/applications/${APP_ID}`, { headers: ADMIN_HEADER });
    expect(res.status).toBe(404);
  });
});
