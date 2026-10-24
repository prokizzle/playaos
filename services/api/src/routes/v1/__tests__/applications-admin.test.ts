import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const workflowMock = vi.fn();
const workflowOptionsMock = vi.fn();
vi.mock("@playa-os/portal-data/applications/workflow", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/portal-data/applications/workflow")>(
    "@playa-os/portal-data/applications/workflow",
  )),
  runApplicationWorkflow: workflowMock,
}));
vi.mock("@playa-os/portal-data/applications/workflow-options", () => ({
  getApplicationWorkflowOptions: workflowOptionsMock,
}));
const { transitionMock, getApplicationByIdMock, listApplicationsMock, capacityMock, activeYearMock } = vi.hoisted(
  () => ({
    transitionMock: vi.fn(),
    getApplicationByIdMock: vi.fn(),
    listApplicationsMock: vi.fn(),
    capacityMock: vi.fn(),
    activeYearMock: vi.fn(),
  }),
);

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    getProfileById: vi.fn().mockResolvedValue({ name: "Admin Ada" }),
    getApplicationById: getApplicationByIdMock,
    listApplications: listApplicationsMock,
  };
});

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

vi.mock("@playa-os/portal-data/applications/transition", () => ({
  transitionApplicationForOrg: transitionMock,
}));

vi.mock("@playa-os/portal-data/applications/capacity", () => ({
  getApplicationCapacityForOrg: capacityMock,
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: activeYearMock,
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
  activeYearMock.mockResolvedValue(2026);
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

describe("GET /admin/applications (PLA-1322)", () => {
  function adminListRow(overrides: Record<string, unknown> = {}) {
    return {
      id: APP_ID,
      userId: "user-1",
      orgId: ORG_ID,
      status: "pending",
      year: 2026,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      profile_userId: { id: "user-1", name: "Ada Lovelace", email: "ada@example.com", phone: "+15551234567" },
      profile_referredByUserId: { id: "ref-1", name: "Grace Hopper" },
      ...overrides,
    };
  }

  it("returns 401 without a member token", async () => {
    const res = await applicationsAdminRouter.request("/admin/applications", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(listApplicationsMock).not.toHaveBeenCalled();
  });

  it("returns 403 for a non-admin member", async () => {
    const res = await applicationsAdminRouter.request("/admin/applications", {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(listApplicationsMock).not.toHaveBeenCalled();
  });

  it("returns the admin shape with phone and referrer, and forwards the filters", async () => {
    listApplicationsMock.mockResolvedValue([adminListRow()]);
    const res = await applicationsAdminRouter.request(
      "/admin/applications?status=pending&year=2026&virginBurner=true&hasReferral=true&q=ada",
      { headers: ADMIN_HEADER },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: Array<{ phone: string | null; referrer: { id: string; name: string | null } | null }>;
      nextCursor: string | null;
    };
    expect(body.data[0].phone).toBe("+15551234567");
    expect(body.data[0].referrer).toEqual({ id: "ref-1", name: "Grace Hopper" });
    expect(listApplicationsMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({
        status: "pending",
        year: 2026,
        virginBurner: true,
        hasReferral: true,
        search: "ada",
      }),
    );
  });

  it("omits boolean filters when the query params are absent", async () => {
    listApplicationsMock.mockResolvedValue([]);
    await applicationsAdminRouter.request("/admin/applications", { headers: ADMIN_HEADER });
    expect(listApplicationsMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ virginBurner: undefined, hasReferral: undefined, search: undefined }),
    );
  });

  it("returns 403 without the applications:read scope", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: "k", scopes: [], plan: "free" });
    const res = await applicationsAdminRouter.request("/admin/applications", { headers: ADMIN_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("GET /admin/applications/capacity (PLA-1328)", () => {
  it("returns 401 without a member token", async () => {
    const res = await applicationsAdminRouter.request("/admin/applications/capacity", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(capacityMock).not.toHaveBeenCalled();
  });

  it("returns 403 for a non-admin member", async () => {
    const res = await applicationsAdminRouter.request("/admin/applications/capacity", {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(capacityMock).not.toHaveBeenCalled();
  });

  it("defaults to the org's active camp year", async () => {
    capacityMock.mockResolvedValue({ atCapacity: true, current: 150, limit: 150 });
    const res = await applicationsAdminRouter.request("/admin/applications/capacity", { headers: ADMIN_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ atCapacity: true, current: 150, limit: 150 });
    expect(activeYearMock).toHaveBeenCalledWith(ORG_ID);
    expect(capacityMock).toHaveBeenCalledWith(ORG_ID, expect.anything(), 2026);
  });

  it("uses an explicit year without resolving the active year", async () => {
    capacityMock.mockResolvedValue({ atCapacity: false, current: 4, limit: 10 });
    const res = await applicationsAdminRouter.request("/admin/applications/capacity?year=2025", {
      headers: ADMIN_HEADER,
    });
    expect(res.status).toBe(200);
    expect(activeYearMock).not.toHaveBeenCalled();
    expect(capacityMock).toHaveBeenCalledWith(ORG_ID, expect.anything(), 2025);
  });

  it("is not read as an application id by the detail route", async () => {
    capacityMock.mockResolvedValue({ atCapacity: false, current: 0, limit: 0 });
    await applicationsAdminRouter.request("/admin/applications/capacity", { headers: ADMIN_HEADER });
    expect(getApplicationByIdMock).not.toHaveBeenCalled();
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
      profile_userId: { id: "user-1", name: "Ada", email: "ada@example.com", phone: null, birthday: "1990-05-01" },
      socials: "@ada",
      interviewerNotes: [{ interviewer: "Grace", date: "2026-05-01", note: "Strong" }],
      interviewRedFlags: [],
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
    expect(body.birthday).toBe("1990-05-01");
    expect(body.socials).toBe("@ada");
    expect(body.interviewerNotes).toEqual([{ interviewer: "Grace", date: "2026-05-01", note: "Strong" }]);
    expect(body.interviewRedFlags).toEqual([]);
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

describe("application workflow", () => {
  const path = `/admin/applications/${APP_ID}/workflow`;
  const body = JSON.stringify({ action: "red_flag", flag: "Concern" });
  it("requires an admin member before dispatch", async () => {
    for (const [headers, status] of [
      [ORG_KEY_ONLY, 401],
      [{ ...ORG_KEY_ONLY, ...asMember() }, 403],
    ] as const) {
      const res = await applicationsAdminRouter.request(path, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body,
      });
      expect(res.status).toBe(status);
    }
    expect(workflowMock).not.toHaveBeenCalled();
  });
  it("supplies authenticated org and actor, never request-supplied identity", async () => {
    workflowMock.mockResolvedValue({ applicationId: APP_ID });
    const res = await applicationsAdminRouter.request(path, {
      method: "POST",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body,
    });
    expect(res.status).toBe(200);
    expect(workflowMock).toHaveBeenCalledWith({
      orgId: ORG_ID,
      applicationId: APP_ID,
      actorProfileId: expect.any(String),
      operation: { action: "red_flag", flag: "Concern" },
    });
  });
  it("rejects malformed manual dates before dispatch", async () => {
    const res = await applicationsAdminRouter.request(path, {
      method: "POST",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "schedule_manual", scheduledAt: "tomorrow" }),
    });
    expect(res.status).toBe(400);
    expect(workflowMock).not.toHaveBeenCalled();
  });
  it("maps foreign applications to 404", async () => {
    const { ApplicationWorkflowError } = await import("@playa-os/portal-data/applications/workflow");
    workflowMock.mockRejectedValue(new ApplicationWorkflowError("not_found", "Application not found"));
    const res = await applicationsAdminRouter.request(path, {
      method: "POST",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body,
    });
    expect(res.status).toBe(404);
  });
  it("registers selector route ahead of dynamic id and scopes its reads", async () => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "key",
      scopes: ["applications:read", "members:read"],
      plan: "free",
    });
    workflowOptionsMock.mockResolvedValue({ admins: [], workload: [], referrers: [] });
    const res = await applicationsAdminRouter.request("/admin/applications/workflow-options?q=Alice", {
      headers: ADMIN_HEADER,
    });
    expect(res.status).toBe(200);
    expect(workflowOptionsMock).toHaveBeenCalledWith(ORG_ID, { q: "Alice" });
  });
  it("requires members:read for selectors", async () => {
    const res = await applicationsAdminRouter.request("/admin/applications/workflow-options?q=Alice", {
      headers: ADMIN_HEADER,
    });
    expect(res.status).toBe(403);
    expect(workflowOptionsMock).not.toHaveBeenCalled();
  });
});

describe("admin application capability scope projection", () => {
  it.each([
    { endpoint: "list", writable: false },
    { endpoint: "detail", writable: false },
    { endpoint: "list", writable: true },
    { endpoint: "detail", writable: true },
  ])("projects $endpoint capabilities for write access=$writable", async ({ endpoint, writable }) => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "22222222-2222-4222-8222-222222222222",
      scopes: writable ? ["applications:read", "applications:write"] : ["applications:read"],
      plan: "free",
    });
    const application = {
      id: APP_ID,
      userId: "user-1",
      orgId: ORG_ID,
      status: "pending",
      year: 2027,
      createdAt: null,
      updatedAt: null,
      agreesToPrinciples: true,
    };
    listApplicationsMock.mockResolvedValue([application]);
    getApplicationByIdMock.mockResolvedValue(application);
    const response = await applicationsAdminRouter.request(
      endpoint === "list" ? "/admin/applications" : `/admin/applications/${APP_ID}`,
      { headers: ADMIN_HEADER },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    const row = endpoint === "list" ? body.data[0] : body;
    expect(row.workflowCapabilities).toMatchObject({
      invite: { enabled: writable },
      interviewNote: { enabled: writable },
      annotations: { notes: writable, tags: writable, scores: writable },
    });
    expect(row.workflowCapabilities.transitions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ to: "approved", enabled: writable }),
        expect.objectContaining({ to: "waitlisted", enabled: writable }),
        expect.objectContaining({ to: "interviewed", enabled: false }),
      ]),
    );
    if (!writable) {
      expect(
        row.workflowCapabilities.transitions.every(
          (item: { enabled: boolean; reason?: string }) => !item.enabled && Boolean(item.reason),
        ),
      ).toBe(true);
    }
  });
});
