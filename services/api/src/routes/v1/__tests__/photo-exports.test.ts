import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const { createMock, getJobMock, listMock, downloadMock } = vi.hoisted(() => ({
  createMock: vi.fn(),
  getJobMock: vi.fn(),
  listMock: vi.fn(),
  downloadMock: vi.fn(),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  };
});

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

vi.mock("@playa-os/portal-data/members/photo-export", () => ({
  createMemberPhotoExportJob: createMock,
  getMemberPhotoExportJob: getJobMock,
  listMemberPhotoExportJobs: listMock,
  getMemberPhotoExportDownloadUrl: downloadMock,
}));

vi.mock("@playa-os/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/auth")>();
  return {
    ...actual,
    verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
  };
});

const { photoExportsRouter } = await import("../photo-exports");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER } = await import("./member-token-helpers");

photoExportsRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const JOB_ID = "33333333-3333-4333-8333-333333333333";
const ORG_KEY = { Authorization: "Bearer pk_live_test" };
const ADMIN_HEADER = { ...ORG_KEY, ...MEMBER_HEADER };

function jobRow(overrides: Record<string, unknown> = {}) {
  return {
    id: JOB_ID,
    status: "queued",
    fileName: "member-photos-2026-09-30.zip",
    totalMembers: 12,
    photosIncluded: 0,
    photosMissing: 0,
    photosFailed: 0,
    fileSizeBytes: null,
    errorMessage: null,
    createdAt: "2026-09-30T00:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-4222-8222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

describe("POST /photo-exports", () => {
  it("creates a job for an admin and returns it", async () => {
    createMock.mockResolvedValue({ id: JOB_ID, fileName: "x.zip", totalMembers: 12, status: "queued" });
    getJobMock.mockResolvedValue(jobRow());

    const res = await photoExportsRouter.request("/photo-exports", {
      method: "POST",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ role: "member" }),
    });

    expect(res.status).toBe(201);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.id).toBe(JOB_ID);
    expect(createMock).toHaveBeenCalledWith({
      orgId: ORG_ID,
      profileId: expect.any(String),
      filters: { role: "member" },
    });
  });

  it("rejects a non-admin member", async () => {
    asMember("member");
    const res = await photoExportsRouter.request("/photo-exports", {
      method: "POST",
      headers: { ...ORG_KEY, ...MEMBER_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(403);
    expect(createMock).not.toHaveBeenCalled();
  });

  it("rejects an org key with no member token", async () => {
    const res = await photoExportsRouter.request("/photo-exports", {
      method: "POST",
      headers: { ...ORG_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(401);
  });
});

describe("GET /photo-exports/{jobId}", () => {
  it("returns the job, or 404 when unknown", async () => {
    getJobMock.mockResolvedValue(jobRow({ status: "completed", photosIncluded: 10 }));
    const ok = await photoExportsRouter.request(`/photo-exports/${JOB_ID}`, { headers: ADMIN_HEADER });
    expect(ok.status).toBe(200);
    expect(getJobMock).toHaveBeenCalledWith(ORG_ID, JOB_ID, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    expect(((await ok.json()) as Record<string, unknown>).photosIncluded).toBe(10);

    getJobMock.mockResolvedValue(undefined);
    const missing = await photoExportsRouter.request(`/photo-exports/${JOB_ID}`, { headers: ADMIN_HEADER });
    expect(missing.status).toBe(404);
  });
});

describe("GET /photo-exports/{jobId}/download", () => {
  it("returns a signed URL when ready, 404 otherwise", async () => {
    getJobMock.mockResolvedValue(jobRow());
    downloadMock.mockResolvedValue("https://signed.example/zip");
    const ok = await photoExportsRouter.request(`/photo-exports/${JOB_ID}/download`, { headers: ADMIN_HEADER });
    expect(ok.status).toBe(200);
    expect(downloadMock).toHaveBeenCalledWith(ORG_ID, JOB_ID, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    expect((await ok.json()) as { url: string }).toEqual({
      url: "https://signed.example/zip",
      fileName: "member-photos-2026-09-30.zip",
    });

    downloadMock.mockResolvedValue(null);
    const notReady = await photoExportsRouter.request(`/photo-exports/${JOB_ID}/download`, { headers: ADMIN_HEADER });
    expect(notReady.status).toBe(404);
  });
});
