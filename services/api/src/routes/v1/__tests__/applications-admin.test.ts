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
const { transitionMock, getApplicationByIdMock, listApplicationsMock, capacityMock, activeYearMock, resolveScopeMock } =
  vi.hoisted(() => ({
    transitionMock: vi.fn(),
    getApplicationByIdMock: vi.fn(),
    listApplicationsMock: vi.fn(),
    capacityMock: vi.fn(),
    activeYearMock: vi.fn(),
    resolveScopeMock: vi.fn(),
  }));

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

// Annotation writes run behind the application event's archived check (ADR-128/132).
const { annoMocks, eventCheckMock, ANNOTATION_TX } = vi.hoisted(() => ({
  annoMocks: { addNote: vi.fn(), setTags: vi.fn(), setScore: vi.fn() },
  eventCheckMock: vi.fn(),
  ANNOTATION_TX: { tx: "annotation-write" },
}));
vi.mock("@playa-os/portal-data/applications/annotations", () => ({ getAnnotations: vi.fn(), ...annoMocks }));
vi.mock("../../../lib/application-event-writable", () => ({
  withWritableApplicationEvent: async (orgId: string, id: string, write: (tx: unknown) => Promise<unknown>) => {
    await eventCheckMock(orgId, id);
    return write(ANNOTATION_TX);
  },
}));

vi.mock("@playa-os/portal-data/applications/transition", () => ({
  transitionApplicationForOrg: transitionMock,
}));

vi.mock("@playa-os/portal-data/applications/capacity", () => ({
  getApplicationCapacityForOrg: capacityMock,
}));

// A request with no scope reads the configured active camp year, never the clock (ADR-132).
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: activeYearMock,
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScopeMock,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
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
  eventCheckMock.mockReset().mockResolvedValue(undefined);
  asAdmin();
  activeYearMock.mockResolvedValue({ year: 2026 });
  resolveScopeMock.mockReset();
  resolveScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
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

  it("answers 403 EVENT_READ_ONLY when the application's event is archived (ADR-128/132)", async () => {
    // Arrange
    transitionMock.mockResolvedValue({
      ok: false,
      code: "event_read_only",
      error: "This event is archived and read-only",
    });

    // Act
    const res = await applicationsAdminRouter.request(`/applications/${APP_ID}`, {
      method: "PATCH",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ to: "approved" }),
    });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "This event is archived and read-only", code: "EVENT_READ_ONLY" });
  });

  it("answers 409 EVENT_FULL when the approval would take a seat the event lacks (playa-0i3qp.11.59)", async () => {
    transitionMock.mockResolvedValue({ ok: false, code: "event_full", error: "This event is full." });

    const res = await applicationsAdminRouter.request(`/applications/${APP_ID}`, {
      method: "PATCH",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ to: "approved" }),
    });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This event is full.", code: "EVENT_FULL" });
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
    expect(capacityMock).toHaveBeenCalledWith(ORG_ID, expect.anything(), { year: 2026 });
  });

  it("uses an explicit year without resolving the active year", async () => {
    capacityMock.mockResolvedValue({ atCapacity: false, current: 4, limit: 10 });
    const res = await applicationsAdminRouter.request("/admin/applications/capacity?year=2025", {
      headers: ADMIN_HEADER,
    });
    expect(res.status).toBe(200);
    expect(activeYearMock).not.toHaveBeenCalled();
    expect(capacityMock).toHaveBeenCalledWith(ORG_ID, expect.anything(), { year: 2025 });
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
  it("maps an archived event's transition to 403 EVENT_READ_ONLY (ADR-128/132)", async () => {
    // Arrange
    const { ApplicationWorkflowError } = await import("@playa-os/portal-data/applications/workflow");
    workflowMock.mockRejectedValue(
      new ApplicationWorkflowError("event_read_only", "This event is archived and read-only"),
    );

    // Act
    const res = await applicationsAdminRouter.request(path, {
      method: "POST",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "transition", to: "approved" }),
    });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "This event is archived and read-only", code: "EVENT_READ_ONLY" });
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
    expect(workflowOptionsMock).toHaveBeenCalledWith(ORG_ID, { year: 2026 }, { q: "Alice" });
  });
  it("reads workload for the configured camp year, and is 400 with none configured", async () => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "key",
      scopes: ["applications:read", "members:read"],
      plan: "free",
    });
    activeYearMock.mockResolvedValue(null);
    const res = await applicationsAdminRouter.request("/admin/applications/workflow-options?q=Alice", {
      headers: ADMIN_HEADER,
    });
    expect(res.status).toBe(400);
    expect(workflowOptionsMock).not.toHaveBeenCalled();
  });
  it("counts workload for the configured year's event when that year has one", async () => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "key",
      scopes: ["applications:read", "members:read"],
      plan: "free",
    });
    resolveScopeMock.mockResolvedValue({
      status: "event",
      event: { id: EVENT_ID, name: "Burn 2026", slug: "burn-2026", startDate: "2026-08-30", endDate: null },
    });
    workflowOptionsMock.mockResolvedValue({ admins: [], workload: [], referrers: [] });
    const res = await applicationsAdminRouter.request("/admin/applications/workflow-options?q=Alice", {
      headers: ADMIN_HEADER,
    });
    expect(res.status).toBe(200);
    expect(resolveScopeMock).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG_ID, year: 2026 }));
    expect(workflowOptionsMock).toHaveBeenCalledWith(ORG_ID, { year: 2026, eventId: EVENT_ID }, { q: "Alice" });
  });
  it("answers a configured year with two events 409, and the retry with its eventId reads that event", async () => {
    // Before: the route accepted only q and excludeUserId, so the suggested retry failed the same way.
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "key",
      scopes: ["applications:read", "members:read"],
      plan: "free",
    });
    const burn = { id: EVENT_ID, name: "Burn 2026", slug: "burn-2026", startDate: "2026-08-30", endDate: null };
    const retreat = { ...burn, id: OTHER_EVENT_ID, name: "Retreat", slug: "retreat" };
    resolveScopeMock.mockResolvedValueOnce({ status: "event_required", year: 2026, candidates: [burn, retreat] });
    const first = await applicationsAdminRouter.request("/admin/applications/workflow-options?q=Alice", {
      headers: ADMIN_HEADER,
    });
    expect(first.status).toBe(409);
    expect(await first.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2026 } });

    resolveScopeMock.mockResolvedValueOnce({ status: "event", event: burn });
    workflowOptionsMock.mockResolvedValue({ admins: [], workload: [], referrers: [] });
    const retry = await applicationsAdminRouter.request(
      `/admin/applications/workflow-options?q=Alice&eventId=${EVENT_ID}`,
      { headers: ADMIN_HEADER },
    );
    expect(retry.status).toBe(200);
    expect(resolveScopeMock).toHaveBeenLastCalledWith(expect.objectContaining({ orgId: ORG_ID, eventId: EVENT_ID }));
    expect(workflowOptionsMock).toHaveBeenCalledWith(ORG_ID, { year: 2026, eventId: EVENT_ID }, { q: "Alice" });
  });
  it("rejects an invalid scope param on selectors with 400", async () => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "key",
      scopes: ["applications:read", "members:read"],
      plan: "free",
    });
    const res = await applicationsAdminRouter.request("/admin/applications/workflow-options?eventId=nope", {
      headers: ADMIN_HEADER,
    });
    expect(res.status).toBe(400);
    expect(workflowOptionsMock).not.toHaveBeenCalled();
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

const EVENT_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_EVENT_ID = "44444444-4444-4444-8444-444444444444";
const burn = { id: EVENT_ID, name: "Burn 2026", slug: "burn-2026", startDate: "2026-08-30", endDate: null };
const retreat = { ...burn, id: OTHER_EVENT_ID, name: "Retreat 2026", slug: "retreat-2026", startDate: "2026-04-10" };
const get = (path: string) => applicationsAdminRouter.request(path, { headers: ADMIN_HEADER });

describe("event scope on the admin application reads (ADR-132)", () => {
  it("keeps the unscoped list across every year", async () => {
    listApplicationsMock.mockResolvedValue([]);
    expect((await get("/admin/applications")).status).toBe(200);
    expect(resolveScopeMock).not.toHaveBeenCalled();
    const [, filters] = listApplicationsMock.mock.calls[0] ?? [];
    expect(filters).not.toHaveProperty("eventId");
    expect(filters).not.toHaveProperty("year");
  });

  it("lists one event's applications for an explicit eventId", async () => {
    listApplicationsMock.mockResolvedValue([]);
    resolveScopeMock.mockResolvedValue({ status: "event", event: burn });
    expect((await get(`/admin/applications?eventId=${EVENT_ID}`)).status).toBe(200);
    expect(listApplicationsMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId: EVENT_ID }));
    expect(listApplicationsMock.mock.calls[0]?.[1]).not.toHaveProperty("year");
  });

  it("narrows a year-only request to the year's single event", async () => {
    listApplicationsMock.mockResolvedValue([]);
    resolveScopeMock.mockResolvedValue({ status: "event", event: burn });
    expect((await get("/admin/applications?year=2026")).status).toBe(200);
    expect(listApplicationsMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId: EVENT_ID }));
  });

  it("keeps the year filter for a year with no event, annual rows only", async () => {
    listApplicationsMock.mockResolvedValue([]);
    expect((await get("/admin/applications?year=2024")).status).toBe(200);
    expect(listApplicationsMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ year: 2024, annualOnly: true }),
    );
  });

  it("answers 409 EVENT_REQUIRED for a year with two events, before any read", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event_required", year: 2026, candidates: [burn, retreat] });
    for (const path of ["/admin/applications?year=2026", "/admin/applications/capacity?year=2026"]) {
      const res = await get(path);
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2026 } });
    }
    expect(listApplicationsMock).not.toHaveBeenCalled();
    expect(capacityMock).not.toHaveBeenCalled();
  });

  it("answers 404 for another org's event and 400 for a year that disagrees with it", async () => {
    resolveScopeMock.mockResolvedValueOnce({ status: "event_not_found", eventId: OTHER_EVENT_ID });
    expect((await get(`/admin/applications?eventId=${OTHER_EVENT_ID}`)).status).toBe(404);
    resolveScopeMock.mockResolvedValueOnce({ status: "year_mismatch", eventId: EVENT_ID, year: 2025 });
    expect((await get(`/admin/applications/capacity?eventId=${EVENT_ID}&year=2025`)).status).toBe(400);
    expect(listApplicationsMock).not.toHaveBeenCalled();
    expect(capacityMock).not.toHaveBeenCalled();
  });

  it("counts capacity for one event, so a same-year event never shares the count", async () => {
    capacityMock.mockResolvedValue({ atCapacity: false, current: 3, limit: 10 });
    resolveScopeMock.mockResolvedValue({ status: "event", event: retreat });
    expect((await get(`/admin/applications/capacity?eventId=${OTHER_EVENT_ID}`)).status).toBe(200);
    expect(capacityMock).toHaveBeenCalledWith(ORG_ID, expect.anything(), { eventId: OTHER_EVENT_ID });
  });

  it("reports capacity for an undated event named by eventId alone", async () => {
    capacityMock.mockResolvedValue({ atCapacity: false, current: 1, limit: 10 });
    resolveScopeMock.mockResolvedValue({ status: "event", event: { ...retreat, startDate: null, endDate: null } });
    expect((await get(`/admin/applications/capacity?eventId=${OTHER_EVENT_ID}`)).status).toBe(200);
    expect(resolveScopeMock).toHaveBeenCalledWith({ orgId: ORG_ID, year: undefined, eventId: OTHER_EVENT_ID });
    expect(activeYearMock).not.toHaveBeenCalled();
    expect(capacityMock).toHaveBeenCalledWith(ORG_ID, expect.anything(), { eventId: OTHER_EVENT_ID });
  });

  it("answers 400 for capacity when no camp year is configured and no scope is sent", async () => {
    activeYearMock.mockResolvedValue(null);
    expect((await get("/admin/applications/capacity")).status).toBe(400);
    expect(capacityMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed eventId with the standard 400 envelope", async () => {
    const res = await get("/admin/applications?eventId=not-a-uuid");
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION" });
  });
});

describe("annotation writes on an archived event's application (ADR-128/132)", () => {
  const writes = [
    { name: "POST notes", suffix: "notes", method: "POST", body: { body: "hi" }, core: annoMocks.addNote },
    { name: "PUT tags", suffix: "tags", method: "PUT", body: { tags: ["a"] }, core: annoMocks.setTags },
    { name: "PUT scores", suffix: "scores", method: "PUT", body: { value: 4 }, core: annoMocks.setScore },
  ];
  const send = (suffix: string, method: string, body: unknown) =>
    applicationsAdminRouter.request(`/applications/${APP_ID}/${suffix}`, {
      method,
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  it.each(writes)("$name answers 403 EVENT_READ_ONLY and writes nothing", async ({ suffix, method, body, core }) => {
    // Arrange
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    eventCheckMock.mockRejectedValue(new EventReadOnlyError("22222222-2222-4222-8222-222222222222"));

    // Act
    const res = await send(suffix, method, body);

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({
      code: "EVENT_READ_ONLY",
      details: { eventId: "22222222-2222-4222-8222-222222222222" },
    });
    expect(eventCheckMock).toHaveBeenCalledWith(ORG_ID, APP_ID);
    expect(core).not.toHaveBeenCalled();
  });

  it("writes a note on the checked transaction for a writable event", async () => {
    // Arrange
    annoMocks.addNote.mockResolvedValue({
      ok: true,
      value: { id: "n1", authorId: "a", authorName: "Admin Ada", body: "hi", createdAt: "t" },
    });

    // Act
    const res = await send("notes", "POST", { body: "hi" });

    // Assert
    expect(res.status).toBe(201);
    expect(annoMocks.addNote).toHaveBeenCalledWith(
      expect.objectContaining({ db: ANNOTATION_TX, applicationId: APP_ID }),
    );
  });
});
