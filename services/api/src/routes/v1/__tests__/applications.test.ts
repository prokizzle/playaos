import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock @playa-os/db before importing the router so apiKeyAuth and the
// application queries use our stubs instead of the real DB.
const validateApiKeyMock = vi.fn();
const listApplicationsMock = vi.fn();
const getApplicationByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    listApplications: listApplicationsMock,
    getApplicationById: getApplicationByIdMock,
  };
});

// Member token (PLA-1195): route the JWT verify through the shared helpers so
// `asMember()` / `asAdmin()` can prime it per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { applicationsRouter } = await import("../applications");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");

applicationsRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const APPLICATION_ID = "33333333-3333-4333-8333-333333333333";
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const ADMIN_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };

function applicationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: APPLICATION_ID,
    userId: SELF_PROFILE_ID,
    orgId: ORG_ID,
    status: "pending",
    year: 2026,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    profile_userId: { id: SELF_PROFILE_ID, name: "Ada Lovelace", email: "ada@example.com", phone: null },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-4222-8222-222222222222",
    scopes: ["applications:read"],
    plan: "free",
  });
});

describe("GET /applications (member scoping, PLA-1195)", () => {
  it("returns 401 with an org key but no member token — the unscoped call fails, it does not over-fetch", async () => {
    const res = await applicationsRouter.request("/applications", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(listApplicationsMock).not.toHaveBeenCalled();
  });

  it("pins a non-admin caller to their own application", async () => {
    listApplicationsMock.mockResolvedValue([applicationRow()]);
    const res = await applicationsRouter.request("/applications?status=pending", {
      headers: { ...ORG_KEY_ONLY, ...asMember("applicant") },
    });
    expect(res.status).toBe(200);
    expect(listApplicationsMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ status: "pending", userId: SELF_PROFILE_ID }),
    );
    const body = (await res.json()) as { data: Array<{ email: string }> };
    expect(body.data[0].email).toBe("ada@example.com");
  });

  it("lets an admin list the whole camp", async () => {
    listApplicationsMock.mockResolvedValue([]);
    const res = await applicationsRouter.request("/applications", { headers: ADMIN_HEADER });
    expect(res.status).toBe(200);
    expect(listApplicationsMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ userId: undefined }));
  });

  it("returns 403 without the applications:read scope", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: "k", scopes: [], plan: "free" });
    const res = await applicationsRouter.request("/applications", { headers: ADMIN_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("GET /applications/{id} (member scoping, PLA-1195)", () => {
  it("returns 401 with an org key but no member token", async () => {
    const res = await applicationsRouter.request(`/applications/${APPLICATION_ID}`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(getApplicationByIdMock).not.toHaveBeenCalled();
  });

  it("returns a non-admin caller's own application", async () => {
    getApplicationByIdMock.mockResolvedValue(applicationRow());
    const res = await applicationsRouter.request(`/applications/${APPLICATION_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember("applicant") },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { userId: string }).userId).toBe(SELF_PROFILE_ID);
  });

  it("returns 404 (not the row) when a non-admin caller fetches someone else's application", async () => {
    getApplicationByIdMock.mockResolvedValue(applicationRow({ userId: OTHER_PROFILE_ID }));
    const res = await applicationsRouter.request(`/applications/${APPLICATION_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember("applicant") },
    });
    expect(res.status).toBe(404);
  });

  it("lets an admin fetch anyone's application, and 404s when it is not in the org", async () => {
    getApplicationByIdMock.mockResolvedValueOnce(applicationRow({ userId: OTHER_PROFILE_ID }));
    const found = await applicationsRouter.request(`/applications/${APPLICATION_ID}`, { headers: ADMIN_HEADER });
    expect(found.status).toBe(200);

    getApplicationByIdMock.mockResolvedValueOnce(undefined);
    const missing = await applicationsRouter.request(`/applications/${APPLICATION_ID}`, { headers: ADMIN_HEADER });
    expect(missing.status).toBe(404);
  });
});
