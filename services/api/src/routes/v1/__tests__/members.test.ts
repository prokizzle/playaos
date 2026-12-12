import { beforeEach, describe, expect, it, vi } from "vitest";

import { NotFoundError } from "../../../lib/errors";

// Mock @playa-os/db before importing the router so apiKeyAuth and the profile
// lookups use our stubs instead of the real DB.
const validateApiKeyMock = vi.fn();
const listProfilesMock = vi.fn();
const getProfileByIdMock = vi.fn();
const getMemberListEnrichmentMock = vi.fn();
const countProfilesMock = vi.fn();

const { createMemberForOrgMock, updateMemberForOrgMock, deactivateMemberForOrgMock, updateMemberSelfMock } = vi.hoisted(
  () => ({
    createMemberForOrgMock: vi.fn(),
    updateMemberForOrgMock: vi.fn(),
    deactivateMemberForOrgMock: vi.fn(),
    updateMemberSelfMock: vi.fn(),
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
    listProfiles: listProfilesMock,
    getProfileById: getProfileByIdMock,
    getMemberListEnrichment: getMemberListEnrichmentMock,
    countProfiles: countProfilesMock,
  };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {},
}));

const resolveYearedMock = vi.hoisted(() => vi.fn());
const configuredYearMock = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/event-scope")>()),
  resolveMemberYearedEventScope: resolveYearedMock,
  requireConfiguredCampYear: configuredYearMock,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: vi.fn().mockResolvedValue({ year: 2026 }),
}));

vi.mock("@playa-os/portal-data/members/admin", () => ({
  createMemberForOrg: createMemberForOrgMock,
  updateMemberForOrg: updateMemberForOrgMock,
  deactivateMemberForOrg: deactivateMemberForOrgMock,
}));

vi.mock("@playa-os/portal-data/members/self-update", () => ({
  updateMemberSelf: updateMemberSelfMock,
}));

// Member token (PLA-1195): route the JWT verify through the shared helpers so
// `asMember()` / `asAdmin()` can prime it per test.
vi.mock("@playa-os/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/auth")>();
  return {
    ...actual,
    verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
  };
});

const { membersRouter } = await import("../members");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, asPendingAdmin, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import(
  "./member-token-helpers"
);

membersRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const ADMIN_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };

function profileRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SELF_PROFILE_ID,
    firstName: "Ada",
    lastName: "Lovelace",
    name: "Ada Lovelace",
    email: "ada@example.com",
    phone: "+15555550100",
    role: "member",
    status: "active",
    orgId: ORG_ID,
    createdAt: "2026-01-01T00:00:00.000Z",
    emergencyContactName: "Byron",
    emergencyContactRelationship: "father",
    emergencyContactPhone: "+15555550101",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  getMemberListEnrichmentMock.mockResolvedValue(new Map());
  countProfilesMock.mockResolvedValue(0);
  configuredYearMock.mockReset().mockResolvedValue(2026);
  resolveYearedMock
    .mockReset()
    .mockImplementation(async (_orgId: string, params: { year?: number; eventId?: string }) =>
      params.eventId
        ? { kind: "event", event: { id: params.eventId, name: "Event" }, year: 2026 }
        : { kind: "annual", year: params.year ?? 2026 },
    );
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-4222-8222-222222222222",
    scopes: ["members:read"],
    plan: "free",
  });
});

describe("GET /members", () => {
  it("stays org-level: an org key alone lists the directory summary", async () => {
    listProfilesMock.mockResolvedValue([profileRow()]);
    const res = await membersRouter.request("/members", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<Record<string, unknown>> };
    expect(body.data[0].id).toBe(SELF_PROFILE_ID);
    // The summary omits the private contact fields.
    expect(body.data[0]).not.toHaveProperty("phone");
    expect(body.data[0]).not.toHaveProperty("emergencyContactPhone");
    // PII-free: no shelter/admin fields on the org-key-only summary either.
    expect(body.data[0]).not.toHaveProperty("invitedAt");
    expect(body.data[0]).not.toHaveProperty("shelterAssignmentStatus");
  });

  it("carries camp-year history and this year's attendance on the summary (PLA-1312)", async () => {
    listProfilesMock.mockResolvedValue([profileRow()]);
    getMemberListEnrichmentMock.mockResolvedValue(
      new Map([
        [
          SELF_PROFILE_ID,
          {
            yearsAttended: [2023, 2024, 2026],
            attendanceResponse: "attending",
            shelterWizardDone: true,
            shelterAssignmentStatus: "confirmed",
          },
        ],
      ]),
    );

    const res = await membersRouter.request("/members", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<Record<string, unknown>> };
    expect(body.data[0].yearsAttended).toEqual([2023, 2024, 2026]);
    expect(body.data[0].attendanceResponse).toBe("attending");
    expect(getMemberListEnrichmentMock).toHaveBeenCalledWith(ORG_ID, [SELF_PROFILE_ID], 2026);
  });

  it("returns the admin list projection to an admin caller (PLA-1312)", async () => {
    listProfilesMock.mockResolvedValue([
      profileRow({ adminRoles: ["finance"], invitedAt: "2026-02-01T00:00:00.000Z" }),
    ]);
    getMemberListEnrichmentMock.mockResolvedValue(
      new Map([
        [
          SELF_PROFILE_ID,
          {
            yearsAttended: [2026],
            attendanceResponse: "attending",
            shelterWizardDone: true,
            shelterAssignmentStatus: "pending",
          },
        ],
      ]),
    );
    asAdmin();

    const res = await membersRouter.request("/members", { headers: ADMIN_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<Record<string, unknown>> };
    expect(body.data[0].phone).toBe("+15555550100");
    expect(body.data[0].adminRoles).toEqual(["finance"]);
    expect(body.data[0].invitedAt).toBe("2026-02-01T00:00:00.000Z");
    expect(body.data[0].shelterWizardDone).toBe(true);
    expect(body.data[0].shelterAssignmentStatus).toBe("pending");
  });

  it("supports offset mode and returns a total (PLA-1312)", async () => {
    listProfilesMock.mockResolvedValue([profileRow()]);
    countProfilesMock.mockResolvedValue(137);

    const res = await membersRouter.request("/members?limit=10&offset=50", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[]; total: number; nextCursor: string | null };
    expect(body.total).toBe(137);
    expect(body.data).toHaveLength(1);
    // offset mode: the caller advances by (offset + limit); no cursor is issued.
    expect(body.nextCursor).toBeNull();
    expect(listProfilesMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ offset: 50, limit: 11 }));
  });

  it("forwards search, sort and attending to the list query", async () => {
    listProfilesMock.mockResolvedValue([]);
    const res = await membersRouter.request("/members?q=ada&sortBy=name&sortOrder=asc&attending=true", {
      headers: ORG_KEY_ONLY,
    });
    expect(res.status).toBe(200);
    expect(listProfilesMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ search: "ada", sortBy: "name", sortOrder: "asc", attending: true, year: 2026 }),
    );
  });

  it("forwards eventId and event-scoped attending to the list query and enrichment", async () => {
    listProfilesMock.mockResolvedValue([profileRow()]);
    const eventId = "33333333-3333-4333-8333-333333333333";
    const res = await membersRouter.request(`/members?eventId=${eventId}&attending=true`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    expect(listProfilesMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId, attending: true }));
    expect(listProfilesMock.mock.calls[0][1]).not.toHaveProperty("year");
    expect(countProfilesMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId, attending: true }));
    expect(getMemberListEnrichmentMock).toHaveBeenCalledWith(ORG_ID, [SELF_PROFILE_ID], 2026, { eventId });
  });

  it("returns 404 for an unknown or foreign eventId before listing", async () => {
    const eventId = "44444444-4444-4444-8444-444444444444";
    resolveYearedMock.mockRejectedValueOnce(new NotFoundError("Event", eventId));
    const res = await membersRouter.request(`/members?eventId=${eventId}&attending=false`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(404);
    expect(resolveYearedMock).toHaveBeenCalledWith(ORG_ID, { year: undefined, eventId }, true);
    expect(listProfilesMock).not.toHaveBeenCalled();
    expect(countProfilesMock).not.toHaveBeenCalled();
  });

  it("400s for a malformed eventId with the standard error envelope, before resolving", async () => {
    const res = await membersRouter.request("/members?eventId=not-a-uuid", { headers: ORG_KEY_ONLY });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: unknown; code: unknown; details?: { fields?: Record<string, string> } };
    expect(body).toMatchObject({ error: "Invalid request parameters", code: "VALIDATION" });
    expect(typeof body.details?.fields?.eventId).toBe("string");
    expect(resolveYearedMock).not.toHaveBeenCalled();
    expect(listProfilesMock).not.toHaveBeenCalled();
  });

  it("resolves an explicit year and scopes attendance to it (ADR-132)", async () => {
    listProfilesMock.mockResolvedValue([profileRow()]);
    const res = await membersRouter.request("/members?year=2025&attending=true", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    expect(resolveYearedMock).toHaveBeenCalledWith(ORG_ID, { year: 2025, eventId: undefined }, true);
    expect(listProfilesMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ attending: true, year: 2025 }));
    expect(getMemberListEnrichmentMock).toHaveBeenCalledWith(ORG_ID, [SELF_PROFILE_ID], 2025);
  });

  it("reads a year's single event when the year resolves to one", async () => {
    resolveYearedMock.mockResolvedValueOnce({ kind: "event", event: { id: "event-y", name: "Y" }, year: 2025 });
    listProfilesMock.mockResolvedValue([profileRow()]);
    expect((await membersRouter.request("/members?year=2025", { headers: ORG_KEY_ONLY })).status).toBe(200);
    expect(listProfilesMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId: "event-y" }));
    expect(getMemberListEnrichmentMock).toHaveBeenCalledWith(ORG_ID, [SELF_PROFILE_ID], 2025, { eventId: "event-y" });
  });

  it("is 409 EVENT_REQUIRED for a year with two events", async () => {
    const { EventRequiredError } = await import("../../../lib/errors");
    resolveYearedMock.mockRejectedValueOnce(new EventRequiredError(2025, []));
    const res = await membersRouter.request("/members?year=2025", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    expect(listProfilesMock).not.toHaveBeenCalled();
  });

  it("keeps the plain list at 200 with no year context when no camp year is configured", async () => {
    const { ValidationError } = await import("../../../lib/errors");
    configuredYearMock.mockRejectedValueOnce(new ValidationError("no active camp year"));
    listProfilesMock.mockResolvedValue([profileRow()]);
    const res = await membersRouter.request("/members", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    expect(resolveYearedMock).not.toHaveBeenCalled();
    expect(getMemberListEnrichmentMock).toHaveBeenCalledWith(ORG_ID, [SELF_PROFILE_ID], null);
  });

  it("forwards eventId without attending as that event's participants", async () => {
    listProfilesMock.mockResolvedValue([]);
    const eventId = "33333333-3333-4333-8333-333333333333";
    const res = await membersRouter.request(`/members?eventId=${eventId}`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    expect(listProfilesMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId }));
    expect(listProfilesMock.mock.calls[0][1]).not.toHaveProperty("attending");
  });

  it("parses comma-separated roles/statuses and forwards them as arrays (PLA-1189)", async () => {
    listProfilesMock.mockResolvedValue([]);
    const res = await membersRouter.request("/members?roles=admin,member&statuses=active,inactive", {
      headers: ORG_KEY_ONLY,
    });
    expect(res.status).toBe(200);
    expect(listProfilesMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ roles: ["admin", "member"], statuses: ["active", "inactive"] }),
    );
  });

  it("rejects cursor and offset together", async () => {
    const res = await membersRouter.request("/members?cursor=o%3A10&offset=10", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(400);
  });
});

describe("GET /members/:id (member scoping, PLA-1195)", () => {
  it("returns 401 with an org key but no member token", async () => {
    const res = await membersRouter.request(`/members/${SELF_PROFILE_ID}`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(getProfileByIdMock).not.toHaveBeenCalled();
  });

  it("returns a non-admin member's own full profile", async () => {
    getProfileByIdMock.mockResolvedValue(profileRow());
    const res = await membersRouter.request(`/members/${SELF_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.phone).toBe("+15555550100");
    expect(body.emergencyContactPhone).toBe("+15555550101");
    expect(getProfileByIdMock).toHaveBeenCalledWith(SELF_PROFILE_ID, ORG_ID);
  });

  it("returns 403 when a non-admin member fetches someone else's profile", async () => {
    const res = await membersRouter.request(`/members/${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(getProfileByIdMock).not.toHaveBeenCalled();
  });

  it("lets an admin fetch anyone in the camp", async () => {
    getProfileByIdMock.mockResolvedValue(profileRow({ id: OTHER_PROFILE_ID }));
    const res = await membersRouter.request(`/members/${OTHER_PROFILE_ID}`, { headers: ADMIN_HEADER });
    expect(res.status).toBe(200);
    expect(getProfileByIdMock).toHaveBeenCalledWith(OTHER_PROFILE_ID, ORG_ID);
  });

  it("returns the admin projection of the editable row to an admin caller (PLA-1312)", async () => {
    getProfileByIdMock.mockResolvedValue(
      profileRow({ id: OTHER_PROFILE_ID, tshirtSize: "M", dietaryRestrictions: ["vegan"], isTestAccount: true }),
    );
    const res = await membersRouter.request(`/members/${OTHER_PROFILE_ID}`, { headers: ADMIN_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.tshirtSize).toBe("M");
    expect(body.dietaryRestrictions).toEqual(["vegan"]);
    expect(body.isTestAccount).toBe(true);
  });

  it("does not expose the admin fields to a member fetching themselves (PLA-1312)", async () => {
    getProfileByIdMock.mockResolvedValue(profileRow({ tshirtSize: "M", isTestAccount: true }));
    const res = await membersRouter.request(`/members/${SELF_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).not.toHaveProperty("tshirtSize");
    expect(body).not.toHaveProperty("isTestAccount");
  });

  it("returns 404 when the profile is not in the key's org", async () => {
    getProfileByIdMock.mockResolvedValue(undefined);
    const res = await membersRouter.request(`/members/${OTHER_PROFILE_ID}`, { headers: ADMIN_HEADER });
    expect(res.status).toBe(404);
  });
});

describe("GET /members/me (PLA-1195)", () => {
  it("resolves to the acting member's own full profile, for members and admins alike", async () => {
    getProfileByIdMock.mockResolvedValue(profileRow());
    const asMemberRes = await membersRouter.request("/members/me", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(asMemberRes.status).toBe(200);
    expect(getProfileByIdMock).toHaveBeenLastCalledWith(SELF_PROFILE_ID, ORG_ID);

    asAdmin();
    const asAdminRes = await membersRouter.request("/members/me", { headers: ADMIN_HEADER });
    expect(asAdminRes.status).toBe(200);
    expect(getProfileByIdMock).toHaveBeenLastCalledWith(SELF_PROFILE_ID, ORG_ID);
  });

  it("returns 401 without a member token", async () => {
    const res = await membersRouter.request("/members/me", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
  });

  it("exposes adminRoles and isDeveloper on the acting member's profile (PLA-1189)", async () => {
    getProfileByIdMock.mockResolvedValue(profileRow({ adminRoles: ["finance"], isDeveloper: true }));
    const res = await membersRouter.request("/members/me", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.adminRoles).toEqual(["finance"]);
    expect(body.isDeveloper).toBe(true);
  });

  it("normalizes legacy adminRoles sentinels and unknown values (PLA-1189)", async () => {
    getProfileByIdMock.mockResolvedValue(profileRow({ adminRoles: ["", "finance", "nope"] }));
    const res = await membersRouter.request("/members/me", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.adminRoles).toEqual(["finance"]);
  });
});

describe("POST /members + PATCH /members/:id (admin writes, PLA-1203)", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "22222222-2222-4222-8222-222222222222",
      scopes: ["members:read", "members:write"],
      plan: "free",
    });
  });

  it("returns 401 without a member token", async () => {
    const res = await membersRouter.request("/members", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
      }),
    });
    expect(res.status).toBe(401);
    expect(createMemberForOrgMock).not.toHaveBeenCalled();
  });

  it("returns 403 when a non-admin member tries to create", async () => {
    const res = await membersRouter.request("/members", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
      }),
    });
    expect(res.status).toBe(403);
    expect(createMemberForOrgMock).not.toHaveBeenCalled();
  });

  it("creates a member for an admin", async () => {
    createMemberForOrgMock.mockResolvedValue({ ok: true, value: { profileId: OTHER_PROFILE_ID } });
    const res = await membersRouter.request("/members", {
      method: "POST",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { profileId: string };
    expect(body.profileId).toBe(OTHER_PROFILE_ID);
    expect(createMemberForOrgMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID, actorProfileId: SELF_PROFILE_ID, email: "ada@example.com" }),
    );
  });

  it("returns 403 when a plain admin creates another admin (API-02)", async () => {
    const res = await membersRouter.request("/members", {
      method: "POST",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", role: "admin" }),
    });
    expect(res.status).toBe(403);
    expect(createMemberForOrgMock).not.toHaveBeenCalled();
  });

  it("maps a forbidden member-write result to 403 and forwards the actor role", async () => {
    createMemberForOrgMock.mockResolvedValue({ ok: false, code: "forbidden", error: "nope" });
    const res = await membersRouter.request("/members", {
      method: "POST",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ firstName: "Ada", lastName: "Lovelace", email: "ada@example.com" }),
    });
    expect(res.status).toBe(403);
    expect(createMemberForOrgMock).toHaveBeenCalledWith(expect.objectContaining({ actorRole: "admin" }));
  });

  it("returns 403 when a non-admin patches another member", async () => {
    const res = await membersRouter.request(`/members/${OTHER_PROFILE_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ firstName: "X" }),
    });
    expect(res.status).toBe(403);
    expect(updateMemberForOrgMock).not.toHaveBeenCalled();
  });

  it("updates a member for an admin", async () => {
    updateMemberForOrgMock.mockResolvedValue({ ok: true, value: { profileId: OTHER_PROFILE_ID } });
    const res = await membersRouter.request(`/members/${OTHER_PROFILE_ID}`, {
      method: "PATCH",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ firstName: "Augusta" }),
    });
    expect(res.status).toBe(200);
    expect(updateMemberForOrgMock).toHaveBeenCalled();
  });

  it("deactivates when status is inactive", async () => {
    deactivateMemberForOrgMock.mockResolvedValue({
      ok: true,
      value: { profileId: OTHER_PROFILE_ID, status: "inactive" },
    });
    const res = await membersRouter.request(`/members/${OTHER_PROFILE_ID}`, {
      method: "PATCH",
      headers: { ...ADMIN_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "inactive" }),
    });
    expect(res.status).toBe(200);
    expect(deactivateMemberForOrgMock).toHaveBeenCalled();
    expect(updateMemberForOrgMock).not.toHaveBeenCalled();
  });
});

describe("PUT /members/me (self-update, PLA-1203)", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "22222222-2222-4222-8222-222222222222",
      scopes: ["members:read", "members:write"],
      plan: "free",
    });
  });

  it("returns 401 without a member token", async () => {
    const res = await membersRouter.request("/members/me", {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({ bio: "hi" }),
    });
    expect(res.status).toBe(401);
  });

  it("updates the acting member", async () => {
    updateMemberSelfMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID } });
    const res = await membersRouter.request("/members/me", {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ bio: "hi" }),
    });
    expect(res.status).toBe(200);
    expect(updateMemberSelfMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID, profileId: SELF_PROFILE_ID, payload: { bio: "hi" } }),
    );
  });
});

const { getMemberPreferencesMock, updateMemberPreferencesMock } = vi.hoisted(() => ({
  getMemberPreferencesMock: vi.fn(),
  updateMemberPreferencesMock: vi.fn(),
}));

vi.mock("@playa-os/portal-data/settings/member-preferences", () => ({
  getMemberPreferences: getMemberPreferencesMock,
  updateMemberPreferences: updateMemberPreferencesMock,
}));

describe("GET/PATCH /members/me/preferences (PLA-1262)", () => {
  it("GET returns the acting member's preferences", async () => {
    getMemberPreferencesMock.mockResolvedValue({ ok: true, value: { emailMarketingOptIn: true } });
    const res = await membersRouter.request("/members/me/preferences", {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.emailMarketingOptIn).toBe(true);
    expect(getMemberPreferencesMock).toHaveBeenCalledWith(expect.objectContaining({ profileId: SELF_PROFILE_ID }));
  });

  it("PATCH updates preferences", async () => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "k",
      scopes: ["members:read", "members:write"],
      plan: "free",
    });
    updateMemberPreferencesMock.mockResolvedValue({ ok: true, value: { emailMarketingOptIn: false } });
    const res = await membersRouter.request("/members/me/preferences", {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ emailMarketingOptIn: false }),
    });
    expect(res.status).toBe(200);
    expect(updateMemberPreferencesMock).toHaveBeenCalledWith(expect.objectContaining({ emailMarketingOptIn: false }));
  });

  it("PATCH maps a forbidden admin-prefs update to 403", async () => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "k",
      scopes: ["members:read", "members:write"],
      plan: "free",
    });
    updateMemberPreferencesMock.mockResolvedValue({ ok: false, code: "forbidden", error: "nope" });
    const res = await membersRouter.request("/members/me/preferences", {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({
        emailMarketingOptIn: true,
        adminNotifications: { applications: true, payments: true, shifts: true, logistics: true },
      }),
    });
    expect(res.status).toBe(403);
  });
});

const { listMemberDevicesMock, registerMemberDeviceMock, deleteMemberDeviceMock } = vi.hoisted(() => ({
  listMemberDevicesMock: vi.fn(),
  registerMemberDeviceMock: vi.fn(),
  deleteMemberDeviceMock: vi.fn(),
}));

vi.mock("@playa-os/portal-data/members/devices", () => ({
  listMemberDevices: listMemberDevicesMock,
  registerMemberDevice: registerMemberDeviceMock,
  deleteMemberDevice: deleteMemberDeviceMock,
}));

describe("GET/POST/DELETE /members/devices (PLA-1261)", () => {
  const DEVICE = {
    id: "d1",
    token: "tok",
    platform: "ios",
    environment: "production",
    isActive: true,
    createdAt: null,
    updatedAt: null,
  };

  it("GET lists the acting member's devices", async () => {
    listMemberDevicesMock.mockResolvedValue({ ok: true, value: [DEVICE] });
    const res = await membersRouter.request("/members/devices", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.devices).toHaveLength(1);
  });

  it("POST registers a device", async () => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "k",
      scopes: ["members:read", "members:write"],
      plan: "free",
    });
    registerMemberDeviceMock.mockResolvedValue({ ok: true, value: { id: "d1" } });
    const res = await membersRouter.request("/members/devices", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ token: "tok", platform: "ios" }),
    });
    expect(res.status).toBe(201);
  });

  it("DELETE unregisters a device", async () => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "k",
      scopes: ["members:read", "members:write"],
      plan: "free",
    });
    deleteMemberDeviceMock.mockResolvedValue({ ok: true, value: { unregistered: true } });
    const res = await membersRouter.request("/members/devices", {
      method: "DELETE",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ token: "tok" }),
    });
    expect(res.status).toBe(200);
  });
});

const { createProfilePhotoUploadUrlMock, setProfilePhotoMock, deleteProfilePhotoMock, getProfilePhotoDownloadUrlMock } =
  vi.hoisted(() => ({
    createProfilePhotoUploadUrlMock: vi.fn(),
    setProfilePhotoMock: vi.fn(),
    deleteProfilePhotoMock: vi.fn(),
    getProfilePhotoDownloadUrlMock: vi.fn(),
  }));

vi.mock("@playa-os/portal-data/members/profile-photo", () => ({
  createProfilePhotoUploadUrl: createProfilePhotoUploadUrlMock,
  setProfilePhoto: setProfilePhotoMock,
  deleteProfilePhoto: deleteProfilePhotoMock,
  getProfilePhotoDownloadUrl: getProfilePhotoDownloadUrlMock,
}));

describe("profile photo (PLA-1263)", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "k",
      scopes: ["members:read", "members:write"],
      plan: "free",
    });
  });

  it("POST upload-url returns a signed URL", async () => {
    createProfilePhotoUploadUrlMock.mockResolvedValue({
      ok: true,
      value: { uploadUrl: "u", path: "p", token: "t", key: "k" },
    });
    const res = await membersRouter.request("/members/me/photo/upload-url", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ contentType: "image/jpeg" }),
    });
    expect(res.status).toBe(200);
    expect(createProfilePhotoUploadUrlMock).toHaveBeenCalledWith(
      expect.objectContaining({ profileId: SELF_PROFILE_ID, contentType: "image/jpeg" }),
    );
  });

  it("POST /members/me/photo sets the photo", async () => {
    setProfilePhotoMock.mockResolvedValue({ ok: true, value: { avatarUrl: "https://cdn/x.jpg" } });
    const res = await membersRouter.request("/members/me/photo", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ key: "k" }),
    });
    expect(res.status).toBe(200);
    expect(setProfilePhotoMock).toHaveBeenCalledWith(expect.objectContaining({ profileId: SELF_PROFILE_ID, key: "k" }));
  });

  it("DELETE /members/me/photo clears the photo", async () => {
    deleteProfilePhotoMock.mockResolvedValue({ ok: true, value: { success: true } });
    const res = await membersRouter.request("/members/me/photo", {
      method: "DELETE",
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(200);
  });
});

describe("partial preference contract", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG_ID, keyId: "k", scopes: ["members:write"], plan: "free" });
  });

  it("accepts coverage-only patch without marketing consent", async () => {
    updateMemberPreferencesMock.mockResolvedValue({ ok: true, value: { emailMarketingOptIn: true } });
    const res = await membersRouter.request("/members/me/preferences", {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ adminNotifications: { shiftCoverageAlerts: true } }),
    });
    expect(res.status).toBe(200);
    expect(updateMemberPreferencesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: ORG_ID,
        profileId: SELF_PROFILE_ID,
        emailMarketingOptIn: undefined,
        adminNotifications: { shiftCoverageAlerts: true },
      }),
    );
  });

  it.each([{}, { adminNotifications: {} }, { adminNotifications: { unknown: true } }])(
    "rejects invalid patch %j",
    async (body) => {
      const res = await membersRouter.request("/members/me/preferences", {
        method: "PATCH",
        headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(res.status).toBe(400);
      expect(updateMemberPreferencesMock).not.toHaveBeenCalled();
    },
  );
});

describe("admin member photo cutover", () => {
  beforeEach(() =>
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG_ID,
      keyId: "k",
      scopes: ["members:read", "members:write"],
      plan: "free",
    }),
  );
  it("forbids ordinary members from replacing another member's photo", async () => {
    const res = await membersRouter.request(`/members/${OTHER_PROFILE_ID}/photo`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ key: "photo" }),
    });
    expect(res.status).toBe(403);
    expect(setProfilePhotoMock).not.toHaveBeenCalled();
  });
  it("checks target membership before signing original upload URLs", async () => {
    getProfileByIdMock.mockResolvedValue(null);
    const res = await membersRouter.request(`/members/${OTHER_PROFILE_ID}/photo/upload-url`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ contentType: "image/jpeg", kind: "original" }),
    });
    expect(res.status).toBe(404);
    expect(getProfileByIdMock).toHaveBeenCalledWith(OTHER_PROFILE_ID, ORG_ID);
    expect(createProfilePhotoUploadUrlMock).not.toHaveBeenCalled();
  });
  it("preserves explicit original clearing after best-effort upload failure", async () => {
    setProfilePhotoMock.mockResolvedValue({ ok: true, value: { avatarUrl: "photo", originalUrl: null } });
    const res = await membersRouter.request(`/members/${OTHER_PROFILE_ID}/photo`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ key: "photo", originalKey: null }),
    });
    expect(res.status).toBe(200);
    expect(setProfilePhotoMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID, profileId: OTHER_PROFILE_ID, originalKey: null }),
    );
  });
});

describe("member-safe directory mode", () => {
  it("requires a member token rather than an organization key alone", async () => {
    const response = await membersRouter.request("/members?directory=true", { headers: ORG_KEY_ONLY });
    expect(response.status).toBe(401);
    expect(listProfilesMock).not.toHaveBeenCalled();
  });

  it("refuses applicant directory enumeration", async () => {
    asMember("applicant");
    const response = await membersRouter.request("/members?directory=true", { headers: ADMIN_HEADER });
    expect(response.status).toBe(403);
    expect(listProfilesMock).not.toHaveBeenCalled();
  });

  it.each(["member", "admin"])("uses the fixed directory projection for %s callers", async (role) => {
    if (role === "member") asMember();
    listProfilesMock.mockResolvedValue([
      profileRow({
        homeCity: "Oakland",
        playaName: "Sparkle",
        showSocialsInDirectory: false,
        socialMedia: { instagram: "private" },
        adminRoles: ["finance"],
      }),
    ]);
    const response = await membersRouter.request(
      `/members?directory=true&id=${OTHER_PROFILE_ID}&q=Sparkle&homeCity=Oak&attending=true&limit=2&offset=4`,
      { headers: ADMIN_HEADER },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data[0]).toMatchObject({ playaName: "Sparkle", homeCity: "Oakland", socialMedia: null });
    for (const key of [
      "email",
      "phone",
      "emergencyContactPhone",
      "adminRoles",
      "orgId",
      "firstName",
      "lastName",
      "invitedAt",
    ])
      expect(body.data[0]).not.toHaveProperty(key);
    const filters = {
      directory: true,
      id: OTHER_PROFILE_ID,
      search: "Sparkle",
      homeCity: "Oak",
      attending: true,
      year: 2026,
      sortBy: "name",
      sortOrder: "asc",
    };
    expect(listProfilesMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ ...filters, limit: 3, offset: 4 }));
    expect(countProfilesMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining(filters));
    expect(getMemberListEnrichmentMock).toHaveBeenCalledWith(ORG_ID, [SELF_PROFILE_ID], 2026, { directory: true });
    expect(getProfileByIdMock).not.toHaveBeenCalled();
  });

  it("returns an empty page for a missing or ineligible detail id", async () => {
    asMember();
    listProfilesMock.mockResolvedValue([]);
    countProfilesMock.mockResolvedValue(0);
    const response = await membersRouter.request(`/members?directory=true&id=${OTHER_PROFILE_ID}`, {
      headers: ADMIN_HEADER,
    });
    expect(await response.json()).toMatchObject({ data: [], total: 0, nextCursor: null });
  });

  it("validates directory-only IDs and refuses filters outside directory mode", async () => {
    for (const query of [
      "directory=true&id=nope",
      "homeCity=Oak",
      "directory=true&shelterId=nope",
      "directory=true&shiftTypeId=nope",
    ]) {
      const response = await membersRouter.request(`/members?${query}`, { headers: ADMIN_HEADER });
      expect(response.status).toBe(400);
    }
    expect(listProfilesMock).not.toHaveBeenCalled();
  });
});

describe("original-only photo writes", () => {
  beforeEach(() =>
    validateApiKeyMock.mockResolvedValue({ orgId: ORG_ID, keyId: "k", scopes: ["members:write"], plan: "free" }),
  );
  it("commits an original for the authenticated member without an avatar key", async () => {
    setProfilePhotoMock.mockResolvedValue({ ok: true, value: { avatarUrl: "avatar", originalUrl: "original" } });
    const res = await membersRouter.request("/members/me/photo", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ originalKey: "original" }),
    });
    expect(res.status).toBe(200);
    expect(setProfilePhotoMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID, profileId: SELF_PROFILE_ID, key: undefined, originalKey: "original" }),
    );
  });
  it("allows an admin original-only write for a member in their camp", async () => {
    setProfilePhotoMock.mockResolvedValue({ ok: true, value: { avatarUrl: "avatar", originalUrl: "original" } });
    const res = await membersRouter.request(`/members/${OTHER_PROFILE_ID}/photo`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ originalKey: "original" }),
    });
    expect(res.status).toBe(200);
    expect(setProfilePhotoMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID, profileId: OTHER_PROFILE_ID, originalKey: "original" }),
    );
    expect(setProfilePhotoMock.mock.calls[0]?.[0].key).toBeUndefined();
  });
  it.each([{}, { originalKey: null }, { originalKey: "" }, { key: "" }])(
    "rejects a missing usable key %j",
    async (body) => {
      const res = await membersRouter.request("/members/me/photo", {
        method: "POST",
        headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(res.status).toBe(400);
      expect(setProfilePhotoMock).not.toHaveBeenCalled();
    },
  );
});

describe("self original photo download", () => {
  beforeEach(() =>
    getProfilePhotoDownloadUrlMock.mockReset().mockResolvedValue({
      ok: true,
      value: { url: "https://storage.example/signed-original", fileName: "Member.jpg" },
    }),
  );

  it("pins a normal member to the resolved profile, ignores target queries, and never invokes admin fallback", async () => {
    const response = await membersRouter.request(
      `/members/me/photo/download-url?userId=${OTHER_PROFILE_ID}&original=false`,
      {
        headers: { ...ORG_KEY_ONLY, ...asMember() },
      },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(getProfilePhotoDownloadUrlMock).toHaveBeenCalledWith({
      db: {},
      orgId: ORG_ID,
      profileId: SELF_PROFILE_ID,
      original: true,
      fallbackToAvatar: false,
    });
    expect(await response.json()).toEqual({ url: "https://storage.example/signed-original", fileName: "Member.jpg" });
  });

  it("does not give administrators a target override on the self route", async () => {
    await membersRouter.request(`/members/me/photo/download-url?profileId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asAdmin() },
    });
    expect(getProfilePhotoDownloadUrlMock).toHaveBeenCalledWith(
      expect.objectContaining({ profileId: SELF_PROFILE_ID }),
    );
  });

  it("requires a verified member token even when the org key is valid", async () => {
    const response = await membersRouter.request("/members/me/photo/download-url", { headers: ORG_KEY_ONLY });
    expect(response.status).toBe(401);
    expect(getProfilePhotoDownloadUrlMock).not.toHaveBeenCalled();
  });

  it("rejects invalid tokens and membership in a different org before storage access", async () => {
    const helpers = await import("./member-token-helpers");
    const headers = { ...ORG_KEY_ONLY, ...asMember() };
    helpers.verifySupabaseJwtMock.mockResolvedValueOnce({ ok: false, reason: "invalid" });
    expect((await membersRouter.request("/members/me/photo/download-url", { headers })).status).toBe(401);
    helpers.getMemberProfileForSupabaseUserMock.mockResolvedValueOnce(null);
    expect((await membersRouter.request("/members/me/photo/download-url", { headers })).status).toBe(403);
    expect(helpers.getMemberProfileForSupabaseUserMock).toHaveBeenCalledWith(helpers.SELF_SUB, ORG_ID);
    expect(getProfilePhotoDownloadUrlMock).not.toHaveBeenCalled();
  });

  it("requires members:read scope", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG_ID, keyId: "k", scopes: ["members:write"], plan: "free" });
    const response = await membersRouter.request("/members/me/photo/download-url", {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(response.status).toBe(403);
    expect(getProfilePhotoDownloadUrlMock).not.toHaveBeenCalled();
  });

  it("preserves missing originals as 404 and upstream failures as errors", async () => {
    getProfilePhotoDownloadUrlMock.mockResolvedValueOnce({ ok: false, code: "not_found", error: "Photo not found" });
    const headers = { ...ORG_KEY_ONLY, ...asMember() };
    expect((await membersRouter.request("/members/me/photo/download-url", { headers })).status).toBe(404);
    getProfilePhotoDownloadUrlMock.mockRejectedValueOnce(new Error("Storage unavailable"));
    expect((await membersRouter.request("/members/me/photo/download-url", { headers })).status).toBe(500);
  });

  it("retains the separate admin route and its existing fallback contract", async () => {
    const memberResponse = await membersRouter.request(`/members/${OTHER_PROFILE_ID}/photo/download-url`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(memberResponse.status).toBe(403);
    expect(getProfilePhotoDownloadUrlMock).not.toHaveBeenCalled();
    const adminResponse = await membersRouter.request(`/members/${OTHER_PROFILE_ID}/photo/download-url`, {
      headers: { ...ORG_KEY_ONLY, ...asAdmin() },
    });
    expect(adminResponse.status).toBe(200);
    expect(getProfilePhotoDownloadUrlMock).toHaveBeenCalledWith({
      db: {},
      orgId: ORG_ID,
      profileId: OTHER_PROFILE_ID,
      original: true,
    });
  });
});

describe("GET /members year scope hides drafts from non-admin member tokens (ADR-128, playa-0i3qp.11.127)", () => {
  const seesDrafts = () => resolveYearedMock.mock.calls.at(-1)?.[2];

  it.each([
    ["a bare org key", () => ({}), true],
    ["an active admin token", () => asAdmin(), true],
    ["a member token", () => asMember(), false],
    ["a not-yet-active admin token", () => asPendingAdmin(), false],
  ])("resolves the scope for %s with seesDrafts=%s", async (_label, as, expected) => {
    listProfilesMock.mockResolvedValue([]);
    const headers = { ...ORG_KEY_ONLY, ...as() };
    const res = await membersRouter.request("/members?year=2025", { headers });
    expect(res.status).toBe(200);
    expect(seesDrafts()).toBe(expected);
  });

  it("answers a member's hidden draft eventId 404 like an unknown one", async () => {
    const eventId = "77777777-7777-4777-8777-777777777777";
    resolveYearedMock.mockRejectedValueOnce(new NotFoundError("Event", eventId));
    const res = await membersRouter.request(`/members?directory=true&eventId=${eventId}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(404);
    expect(seesDrafts()).toBe(false);
    expect(listProfilesMock).not.toHaveBeenCalled();
  });
});
