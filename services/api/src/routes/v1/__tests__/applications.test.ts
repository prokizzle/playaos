import { beforeEach, describe, expect, it, vi } from "vitest";

import * as fixtures from "./hidden-event-fixtures";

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

const resolveScopeMock = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScopeMock,
}));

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
  resolveScopeMock.mockReset();
  resolveScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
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

describe("GET /applications event scope (ADR-132)", () => {
  const EVENT_ID = "44444444-4444-4444-8444-444444444444";
  const OTHER_EVENT_ID = "55555555-5555-4555-8555-555555555555";
  const event = {
    id: EVENT_ID,
    name: "Burn 2026",
    slug: "burn-2026",
    status: "published",
    startDate: "2026-08-25",
    endDate: null,
  };

  beforeEach(() => listApplicationsMock.mockResolvedValue([]));

  it("lists every year when no scope is sent", async () => {
    expect((await applicationsRouter.request("/applications", { headers: ADMIN_HEADER })).status).toBe(200);
    expect(resolveScopeMock).not.toHaveBeenCalled();
    const filters = listApplicationsMock.mock.calls[0]?.[1];
    expect(filters).not.toHaveProperty("eventId");
    expect(filters).not.toHaveProperty("year");
  });

  it("filters one event when eventId is sent", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    const res = await applicationsRouter.request(`/applications?eventId=${EVENT_ID}`, { headers: ADMIN_HEADER });
    expect(res.status).toBe(200);
    expect(listApplicationsMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId: EVENT_ID }));
    expect(listApplicationsMock.mock.calls[0]?.[1]).not.toHaveProperty("year");
  });

  it("filters a year's single event when only the year is sent", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    expect((await applicationsRouter.request("/applications?year=2026", { headers: ADMIN_HEADER })).status).toBe(200);
    expect(listApplicationsMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId: EVENT_ID }));
  });

  it("keeps the year filter for a year with no event", async () => {
    expect((await applicationsRouter.request("/applications?year=2025", { headers: ADMIN_HEADER })).status).toBe(200);
    expect(listApplicationsMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ year: 2025 }));
  });

  it("answers 409 EVENT_REQUIRED for a year with several events", async () => {
    resolveScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2026,
      candidates: [event, { ...event, id: OTHER_EVENT_ID }],
    });
    const res = await applicationsRouter.request("/applications?year=2026", { headers: ADMIN_HEADER });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    expect(listApplicationsMock).not.toHaveBeenCalled();
  });

  it("answers 404 for another org's event", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event_not_found", eventId: OTHER_EVENT_ID });
    const res = await applicationsRouter.request(`/applications?eventId=${OTHER_EVENT_ID}`, { headers: ADMIN_HEADER });
    expect(res.status).toBe(404);
    expect(listApplicationsMock).not.toHaveBeenCalled();
  });

  it("rejects an API-key-only caller with 401 before resolving any scope", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event_required", year: 2026, candidates: [event] });
    const res = await applicationsRouter.request("/applications?year=2026", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(resolveScopeMock).not.toHaveBeenCalled();
  });

  it("keeps a member pinned to their own application inside an event", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    const res = await applicationsRouter.request(`/applications?eventId=${EVENT_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember("applicant") },
    });
    expect(res.status).toBe(200);
    expect(listApplicationsMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ eventId: EVENT_ID, userId: SELF_PROFILE_ID }),
    );
  });
});

describe("GET /applications hides draft events from non-admins (ADR-128, playa-0i3qp.11.127)", () => {
  it("answers a hidden draft, an unknown id, a mismatched year and an undated draft with one 404", async () => {
    resolveScopeMock.mockImplementation(fixtures.resolveHiddenEventFixture);
    const member = asMember("applicant");
    const responses: Array<readonly [Response, string]> = [];
    for (const [, params, eventId] of fixtures.HIDDEN_EVENT_CASES) {
      const res = await applicationsRouter.request(`/applications?${fixtures.caseQuery(params)}`, {
        headers: { ...ORG_KEY_ONLY, ...member },
      });
      responses.push([res, eventId]);
    }
    await fixtures.expectSameHiddenEvent404(responses);
    expect(listApplicationsMock).not.toHaveBeenCalled();
  });

  it("leaves draft-event rows out of a non-admin's all-years list, in the query", async () => {
    listApplicationsMock.mockResolvedValue([]);
    await applicationsRouter.request("/applications", { headers: { ...ORG_KEY_ONLY, ...asMember("applicant") } });
    expect(listApplicationsMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ hideDraftEvents: true }));
  });

  it("keeps drafts for an active admin", async () => {
    listApplicationsMock.mockResolvedValue([]);
    resolveScopeMock.mockImplementation(fixtures.resolveHiddenEventFixture);
    const all = await applicationsRouter.request("/applications", { headers: ADMIN_HEADER });
    const draft = await applicationsRouter.request(
      `/applications?eventId=${fixtures.DRAFT_EVENT_ID}&year=${fixtures.DRAFT_YEAR}`,
      { headers: { ...ORG_KEY_ONLY, ...asAdmin() } },
    );
    expect([all.status, draft.status]).toEqual([200, 200]);
    expect(listApplicationsMock).toHaveBeenNthCalledWith(
      1,
      ORG_ID,
      expect.objectContaining({ hideDraftEvents: false }),
    );
    expect(listApplicationsMock).toHaveBeenNthCalledWith(
      2,
      ORG_ID,
      expect.objectContaining({ eventId: fixtures.DRAFT_EVENT_ID, hideDraftEvents: false }),
    );
  });
});
