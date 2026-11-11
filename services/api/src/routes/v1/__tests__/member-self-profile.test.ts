import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const updateMock = vi.fn();
const readMock = vi.fn();
const eventUpdateMock = vi.fn();
const resolveScope = vi.fn();
const eventCampYear = vi.fn();
const activeYear = vi.fn();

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

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

vi.mock("@playa-os/portal-data/members/self-profile", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/members/self-profile")>();
  return {
    ...actual,
    updateMemberSelfProfile: updateMock,
    getMemberSelfProfile: readMock,
    findMemberReferrers: vi.fn().mockResolvedValue([]),
    getMemberReferrer: vi.fn().mockResolvedValue(null),
  };
});
vi.mock("@playa-os/portal-data/members/self-profile-event", () => ({
  updateMemberSelfProfileForEvent: eventUpdateMock,
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScope,
  getEventCampYear: eventCampYear,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: activeYear }));
const { memberSelfProfileRouter: router } = await import("../member-self-profile");
const { errorHandler } = await import("../../../middleware/error-handler");
const { memberSelfCampYearSchema, memberSelfProfileFieldsSchema } = await import(
  "@playa-os/portal-data/members/self-profile"
);
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");

router.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  activeYear.mockReset().mockResolvedValue({ year: 2026 });
  resolveScope.mockReset().mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  // By default an event's storage camp year is its start year.
  eventCampYear
    .mockReset()
    .mockImplementation(async (_orgId: string, event: { startDate: string | null }) =>
      event.startDate ? Number(event.startDate.slice(0, 4)) : null,
    );
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

describe("member self profile", () => {
  const url = "/members/me/profile";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  it("pins partial profile and travel edits to the authenticated member", async () => {
    asMember();
    updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: 2026 } });
    const body = {
      profile: { emergencyContactPhone: "123" },
      campYear: { arrivalDate: "2026-08-20", isStrike: false },
      year: 2026,
    };
    const response = await router.request(url, { method: "PATCH", headers, body: JSON.stringify(body) });
    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, body, 2026);
  });
  it("binds attendance-history-only writes to the verified member", async () => {
    asMember();
    updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: null } });
    expect(
      (await router.request(url, { method: "PATCH", headers, body: JSON.stringify({ yearsAttended: [2025] }) })).status,
    ).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { yearsAttended: [2025] }, 2026);
  });
  it.each([
    {},
    { yearsAttended: [2099] },
    { yearsAttended: [2025, 2025] },
    { profile: { role: "admin" } },
    { profileId: SELF_PROFILE_ID, profile: { bio: "test" } },
    { profile: { orgId: ORG } },
    { campYear: { arrivalDate: "invalid" } },
    { campYear: { transportMode: "flying" } },
    { profile: { showSocialsInDirectory: "false" } },
  ])("rejects invalid or privileged fields %j", async (body) => {
    const response = await router.request(url, { method: "PATCH", headers, body: JSON.stringify(body) });
    expect(response.status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("requires a member credential", async () => {
    expect((await router.request(url, { headers: ORG_KEY_ONLY })).status).toBe(401);
    expect(readMock).not.toHaveBeenCalled();
  });
  it("requires write scope", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG, keyId: "k", scopes: ["members:read"], plan: "free" });
    expect(
      (await router.request(url, { method: "PATCH", headers, body: JSON.stringify({ profile: { bio: "test" } }) }))
        .status,
    ).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it("returns a missing member as 404", async () => {
    readMock.mockResolvedValue(null);
    expect((await router.request(url, { headers })).status).toBe(404);
    expect(readMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { year: 2026 });
  });
  it("returns a missing camp year as validation failure", async () => {
    updateMock.mockResolvedValue({ ok: false, code: "validation", error: "Camp year not found" });
    expect(
      (await router.request(url, { method: "PATCH", headers, body: JSON.stringify({ campYear: { isStrike: true } }) }))
        .status,
    ).toBe(400);
  });
});

describe("member self profile event scope (ADR-132, playa-0i3qp.11.3.6)", () => {
  const url = "/members/me/profile";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const eventA = {
    id: EVENT_A,
    name: "Burn A",
    slug: "burn-a",
    status: "published",
    startDate: "2026-08-25",
    endDate: "2026-09-02",
  };
  // Every profile field nullable except the two below; build a schema-valid row from the shape.
  const fields = Object.fromEntries(Object.keys(memberSelfProfileFieldsSchema.shape).map((key) => [key, null]));
  const profile = {
    profile: { ...fields, id: SELF_PROFILE_ID, referralCode: "REF" },
    campYear: null,
    yearsAttended: [],
  };
  const patch = (body: unknown) => router.request(url, { method: "PATCH", headers, body: JSON.stringify(body) });

  beforeEach(() => asMember());

  it("reads the profile without travel state when no scope is sent and no year is configured", async () => {
    activeYear.mockResolvedValue(null);
    readMock.mockResolvedValue(profile);
    const response = await router.request(url, { headers });
    expect(response.status).toBe(200);
    expect(readMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { year: null });
  });

  it("reads the configured camp year when no scope param is sent", async () => {
    readMock.mockResolvedValue(profile);
    const response = await router.request(url, { headers });
    expect(response.status).toBe(200);
    expect(resolveScope).not.toHaveBeenCalled();
    expect(readMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { year: 2026 });
    expect((await response.json()).eventId).toBeNull();
  });

  it("reads an explicit event's travel state and reports the event", async () => {
    resolveScope.mockResolvedValue({ status: "event", event: eventA });
    readMock.mockResolvedValue(profile);
    const response = await router.request(`${url}?eventId=${EVENT_A}`, { headers });
    expect(response.status).toBe(200);
    expect(readMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { year: 2026, eventId: EVENT_A });
    expect((await response.json()).eventId).toBe(EVENT_A);
  });

  it("reads and writes an event moved off its mapped camp year under the mapped year (#2366 review)", async () => {
    // Mapped to camp year 2026, now starting in 2027: the reader carries 2026's annual values only
    // when it is asked for 2026, so the start year would blank fields a save then overwrites.
    const moved = { ...eventA, startDate: "2027-08-25", endDate: "2027-09-02" };
    resolveScope.mockResolvedValue({ status: "event", event: moved });
    eventCampYear.mockResolvedValue(2026);
    readMock.mockResolvedValue(profile);
    const read = await router.request(`${url}?eventId=${EVENT_A}`, { headers });
    expect(read.status).toBe(200);
    expect(readMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { year: 2026, eventId: EVENT_A });
    eventUpdateMock.mockResolvedValue({
      ok: true,
      value: { profileId: SELF_PROFILE_ID, year: 2026, eventId: EVENT_A },
    });
    const body = { eventId: EVENT_A, campYear: { arrivalDate: "2027-08-20" } };
    expect((await patch(body)).status).toBe(200);
    expect(eventUpdateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { eventId: EVENT_A, year: 2026 }, body);
  });

  it("reads a year-only GET from the annual row, as a year-only PATCH writes it (#2366 review)", async () => {
    // One unmapped event in 2026: no main-event mirror reaches its participation, so a year-only
    // read of the event would never show what a year-only save stored.
    resolveScope.mockResolvedValue({ status: "event", event: eventA });
    let annualArrival: string | null = null;
    updateMock.mockImplementation(
      async (_org: string, _profile: string, body: { campYear?: { arrivalDate?: string } }) => {
        annualArrival = body.campYear?.arrivalDate ?? annualArrival;
        return { ok: true, value: { profileId: SELF_PROFILE_ID, year: 2026 } };
      },
    );
    const emptyYear = Object.fromEntries(Object.keys(memberSelfCampYearSchema.shape).map((key) => [key, null]));
    readMock.mockImplementation(async (_org: string, _profile: string, scope: { eventId?: string }) => ({
      ...profile,
      campYear: scope.eventId ? null : { ...emptyYear, year: 2026, arrivalDate: annualArrival },
    }));

    expect((await patch({ year: 2026, campYear: { arrivalDate: "2026-08-20" } })).status).toBe(200);
    const read = await router.request(`${url}?year=2026`, { headers });

    expect(read.status).toBe(200);
    expect(readMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { year: 2026 });
    const json = await read.json();
    expect(json.eventId).toBeNull();
    expect(json.campYear.arrivalDate).toBe("2026-08-20");
    expect(eventUpdateMock).not.toHaveBeenCalled();
  });

  it("is 409 EVENT_REQUIRED for an ambiguous year", async () => {
    resolveScope.mockResolvedValue({ status: "event_required", year: 2026, candidates: [eventA, eventA] });
    const response = await router.request(`${url}?year=2026`, { headers });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    expect(readMock).not.toHaveBeenCalled();
  });

  it("is 404 for another org's event and 400 for a malformed id", async () => {
    resolveScope.mockResolvedValue({ status: "event_not_found", eventId: EVENT_A });
    expect((await router.request(`${url}?eventId=${EVENT_A}`, { headers })).status).toBe(404);
    expect((await router.request(`${url}?eventId=nope`, { headers })).status).toBe(400);
    expect(readMock).not.toHaveBeenCalled();
  });

  it("writes an event's participation through the event writer", async () => {
    resolveScope.mockResolvedValue({ status: "event", event: eventA });
    eventUpdateMock.mockResolvedValue({
      ok: true,
      value: { profileId: SELF_PROFILE_ID, year: 2026, eventId: EVENT_A },
    });
    const body = { eventId: EVENT_A, campYear: { arrivalDate: "2026-08-20" } };
    const response = await patch(body);
    expect(response.status).toBe(200);
    expect(eventUpdateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { eventId: EVENT_A, year: 2026 }, body);
    expect(updateMock).not.toHaveBeenCalled();
    expect(await response.json()).toEqual({ profileId: SELF_PROFILE_ID, year: 2026, eventId: EVENT_A });
  });

  it("resolves the write scope with write access", async () => {
    resolveScope.mockResolvedValue({ status: "event", event: eventA });
    eventUpdateMock.mockResolvedValue({
      ok: true,
      value: { profileId: SELF_PROFILE_ID, year: 2026, eventId: EVENT_A },
    });
    await patch({ eventId: EVENT_A, campYear: { arrivalDate: "2026-08-20" } });
    expect(resolveScope).toHaveBeenCalledWith(expect.objectContaining({ eventId: EVENT_A }));
  });

  it("refuses an event-path validation failure with 400", async () => {
    resolveScope.mockResolvedValue({ status: "event", event: eventA });
    eventUpdateMock.mockResolvedValue({
      ok: false,
      code: "validation",
      error: "This event does not collect camp details",
    });
    expect((await patch({ eventId: EVENT_A, campYear: { isStrike: true } })).status).toBe(400);
  });

  it("answers an archived event with 403 EVENT_READ_ONLY", async () => {
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    resolveScope.mockResolvedValue({ status: "event", event: eventA });
    eventUpdateMock.mockRejectedValue(new EventReadOnlyError(EVENT_A));
    const response = await patch({ eventId: EVENT_A, campYear: { arrivalDate: "2026-08-20" } });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
  });

  it("writes a year-only PATCH with attendance history to the annual row when the year resolves to one event", async () => {
    resolveScope.mockResolvedValue({ status: "event", event: eventA });
    updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: 2026 } });
    const body = { year: 2026, yearsAttended: [2024, 2025], campYear: { arrivalDate: "2026-08-20" } };
    const response = await patch(body);
    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, body, 2026);
    expect(eventUpdateMock).not.toHaveBeenCalled();
    expect((await response.json()).eventId).toBeNull();
  });

  it("still refuses attendance history sent with an explicit eventId", async () => {
    resolveScope.mockResolvedValue({ status: "event", event: eventA });
    eventUpdateMock.mockResolvedValue({
      ok: false,
      code: "validation",
      error: "Attendance history is annual: send yearsAttended without eventId",
    });
    const response = await patch({ eventId: EVENT_A, yearsAttended: [2025] });
    expect(response.status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("is 409 EVENT_REQUIRED for a year-only PATCH in an ambiguous year", async () => {
    resolveScope.mockResolvedValue({ status: "event_required", year: 2026, candidates: [eventA, eventA] });
    const response = await patch({ year: 2026, yearsAttended: [2025] });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    expect(updateMock).not.toHaveBeenCalled();
    expect(eventUpdateMock).not.toHaveBeenCalled();
  });

  it("writes the annual path when the year resolves to no event", async () => {
    updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: 2026 } });
    const response = await patch({ year: 2026, campYear: { isStrike: true } });
    expect(response.status).toBe(200);
    expect(eventUpdateMock).not.toHaveBeenCalled();
    expect((await response.json()).eventId).toBeNull();
  });

  describe("a draft event is admin-only (ADR-128, playa-0i3qp.11.3.18)", () => {
    const draft = { ...eventA, status: "draft" };

    it("answers a member's draft eventId with 404 on GET and PATCH, reading and writing nothing", async () => {
      resolveScope.mockResolvedValue({ status: "event", event: draft });
      expect((await router.request(`${url}?eventId=${EVENT_A}`, { headers })).status).toBe(404);
      expect((await patch({ eventId: EVENT_A, campYear: { arrivalDate: "2026-08-20" } })).status).toBe(404);
      expect(readMock).not.toHaveBeenCalled();
      expect(eventUpdateMock).not.toHaveBeenCalled();
    });

    it("answers a member eventId that disagrees with year as 404, not 400", async () => {
      resolveScope.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_A, year: 2025 });
      expect((await router.request(`${url}?eventId=${EVENT_A}&year=2025`, { headers })).status).toBe(404);
    });

    it("lets an active admin read and write their own profile on a draft event", async () => {
      asAdmin();
      resolveScope.mockResolvedValue({ status: "event", event: draft });
      readMock.mockResolvedValue(profile);
      expect((await router.request(`${url}?eventId=${EVENT_A}`, { headers })).status).toBe(200);
      expect(readMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { year: 2026, eventId: EVENT_A });
      eventUpdateMock.mockResolvedValue({
        ok: true,
        value: { profileId: SELF_PROFILE_ID, year: 2026, eventId: EVENT_A },
      });
      expect((await patch({ eventId: EVENT_A, campYear: { arrivalDate: "2026-08-20" } })).status).toBe(200);
    });

    const EVENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const EVENT_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const publishedB = { ...eventA, id: EVENT_B, slug: "burn-b" };
    const draftC = { ...eventA, id: EVENT_C, slug: "burn-c", status: "draft" };

    it("never lists a draft in a member's year-only 409", async () => {
      resolveScope.mockResolvedValue({
        status: "event_required",
        year: 2026,
        candidates: [eventA, publishedB, draftC],
      });
      const response = await router.request(`${url}?year=2026`, { headers });
      expect(response.status).toBe(409);
      const body = JSON.stringify(await response.json());
      expect(body).toContain(EVENT_A);
      expect(body).toContain(EVENT_B);
      expect(body).not.toContain(EVENT_C);
      expect(readMock).not.toHaveBeenCalled();
    });

    it.each([
      ["one published event and a draft", [eventA, draftC]],
      ["only drafts", [draft, draftC]],
    ])("resolves a member's year-only request with %s to the annual row", async (_label, candidates) => {
      resolveScope.mockResolvedValue({ status: "event_required", year: 2026, candidates });
      readMock.mockResolvedValue(profile);
      expect((await router.request(`${url}?year=2026`, { headers })).status).toBe(200);
      expect(readMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { year: 2026 });
      updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: 2026 } });
      expect((await patch({ year: 2026, campYear: { arrivalDate: "2026-08-20" } })).status).toBe(200);
      expect(updateMock).toHaveBeenCalled();
      expect(eventUpdateMock).not.toHaveBeenCalled();
    });

    it("still lists a draft in an active admin's year-only 409", async () => {
      asAdmin();
      resolveScope.mockResolvedValue({ status: "event_required", year: 2026, candidates: [eventA, draftC] });
      const response = await router.request(`${url}?year=2026`, { headers });
      expect(response.status).toBe(409);
      expect(JSON.stringify(await response.json())).toContain(EVENT_C);
    });

    const archivedA = { ...eventA, status: "archived" };
    const archivedB = { ...publishedB, status: "archived" };

    it("refuses a member's year-only PATCH on an all-archived year with 403 and still answers GET with 409", async () => {
      resolveScope.mockResolvedValue({ status: "event_required", year: 2026, candidates: [archivedA, archivedB] });
      const write = await patch({ year: 2026, campYear: { arrivalDate: "2026-08-20" } });
      expect(write.status).toBe(403);
      expect(await write.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
      expect(updateMock).not.toHaveBeenCalled();
      expect(eventUpdateMock).not.toHaveBeenCalled();
      const read = await router.request(`${url}?year=2026`, { headers });
      expect(read.status).toBe(409);
      expect(readMock).not.toHaveBeenCalled();
    });

    it.each([
      ["one archived event", { status: "event", event: archivedA }],
      ["one archived event and a draft", { status: "event_required", year: 2026, candidates: [archivedA, draftC] }],
    ])("refuses a member's year-only PATCH on a year with %s with 403", async (_label, resolution) => {
      resolveScope.mockResolvedValue(resolution);
      const write = await patch({ year: 2026, campYear: { arrivalDate: "2026-08-20" } });
      expect(write.status).toBe(403);
      expect(updateMock).not.toHaveBeenCalled();
      expect(eventUpdateMock).not.toHaveBeenCalled();
    });

    it("keeps a member's year-only request on the annual row when the year's event is a draft", async () => {
      resolveScope.mockResolvedValue({ status: "event", event: draft });
      readMock.mockResolvedValue(profile);
      expect((await router.request(`${url}?year=2026`, { headers })).status).toBe(200);
      expect(readMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { year: 2026 });
    });
  });
});

describe("member self profile scope=profile and the unscoped camp-field guard (playa-0i3qp.11.4.19)", () => {
  const url = "/members/me/profile";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  const candidate = (id: string, status = "published") => ({
    id,
    name: `Burn ${id.slice(0, 1)}`,
    slug: `burn-${id.slice(0, 1)}`,
    status,
    startDate: "2026-08-25",
    endDate: "2026-09-02",
  });
  const eventA = candidate("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  const eventB = candidate("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
  const draftC = candidate("cccccccc-cccc-4ccc-8ccc-cccccccccccc", "draft");
  const ambiguous = { status: "event_required", year: 2026, candidates: [eventA, eventB] };
  const fields = Object.fromEntries(Object.keys(memberSelfProfileFieldsSchema.shape).map((key) => [key, null]));
  const profile = {
    profile: { ...fields, id: SELF_PROFILE_ID, referralCode: "REF" },
    campYear: null,
    yearsAttended: [2024],
  };
  const patch = (body: unknown, query = "") =>
    router.request(`${url}${query}`, { method: "PATCH", headers, body: JSON.stringify(body) });

  beforeEach(() => asMember());

  describe("GET scope=profile", () => {
    it("reads the profile with no camp year and resolves no event, even in a year with several events", async () => {
      resolveScope.mockResolvedValue(ambiguous);
      readMock.mockResolvedValue(profile);
      const response = await router.request(`${url}?scope=profile`, { headers });
      expect(response.status).toBe(200);
      expect(readMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { year: null });
      expect(resolveScope).not.toHaveBeenCalled();
      expect(activeYear).not.toHaveBeenCalled();
      expect(await response.json()).toMatchObject({ campYear: null, eventId: null, yearsAttended: [2024] });
    });

    it.each([["year=2026"], [`eventId=${eventA.id}`]])("refuses scope=profile with %s as 400", async (param) => {
      const response = await router.request(`${url}?scope=profile&${param}`, { headers });
      expect(response.status).toBe(400);
      expect(readMock).not.toHaveBeenCalled();
    });

    it("refuses an unknown scope value as 400", async () => {
      expect((await router.request(`${url}?scope=event`, { headers })).status).toBe(400);
      expect(readMock).not.toHaveBeenCalled();
    });

    it("returns a missing member as 404", async () => {
      readMock.mockResolvedValue(null);
      expect((await router.request(`${url}?scope=profile`, { headers })).status).toBe(404);
    });
  });

  describe("PATCH scope=profile", () => {
    it("saves profile fields and attendance history with no camp year", async () => {
      resolveScope.mockResolvedValue(ambiguous);
      updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: null } });
      const body = { profile: { emergencyContactPhone: "123" }, yearsAttended: [2024] };
      const response = await patch(body, "?scope=profile");
      expect(response.status).toBe(200);
      expect(updateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, body, null);
      expect(resolveScope).not.toHaveBeenCalled();
      expect(activeYear).not.toHaveBeenCalled();
      expect(await response.json()).toEqual({ profileId: SELF_PROFILE_ID, year: null, eventId: null });
    });

    it("saves a profile-only body in a year with several events and writes no camp year or participation", async () => {
      // The mobile app's case: no event picked yet, in a year that has two.
      resolveScope.mockResolvedValue(ambiguous);
      updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: null } });
      const body = { profile: { phone: "555-0100" } };
      const response = await patch(body, "?scope=profile");
      expect(response.status).toBe(200);
      // A null annual year with no campYear fields writes no member_camp_years row; the event writer
      // (participation) is never reached.
      expect(updateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, body, null);
      expect(eventUpdateMock).not.toHaveBeenCalled();
      expect(resolveScope).not.toHaveBeenCalled();
      expect((await response.json()).year).toBeNull();
    });

    it.each([
      ["camp-year fields", { profile: { bio: "x" }, campYear: { isStrike: true } }],
      ["a year", { profile: { bio: "x" }, year: 2026 }],
      ["an eventId", { profile: { bio: "x" }, eventId: eventA.id }],
    ])("refuses %s as 400", async (_label, body) => {
      const response = await patch(body, "?scope=profile");
      expect(response.status).toBe(400);
      expect(updateMock).not.toHaveBeenCalled();
      expect(eventUpdateMock).not.toHaveBeenCalled();
    });

    it("returns a missing member as 404", async () => {
      updateMock.mockResolvedValue({ ok: false, code: "not_found", error: "Member not found" });
      expect((await patch({ profile: { bio: "x" } }, "?scope=profile")).status).toBe(404);
    });

    it("refuses an empty campYear object as 400: presence, not key count (#2453 review)", async () => {
      const response = await patch({ profile: { bio: "x" }, campYear: {} }, "?scope=profile");
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: "VALIDATION",
        details: { fields: { campYear: "Camp-year fields need an eventId" } },
      });
      expect(updateMock).not.toHaveBeenCalled();
    });

    it("answers an unknown scope value with the documented error envelope, as the GET does (#2453 review)", async () => {
      const response = await patch({ profile: { bio: "x" } }, "?scope=event");
      const get = await router.request(`${url}?scope=event`, { headers });
      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body).toEqual(await get.json());
      expect(body).toMatchObject({ code: "VALIDATION" });
      expect(updateMock).not.toHaveBeenCalled();
    });

    it("keeps the existing response for a body that fails validation", async () => {
      const response = await patch({ campYear: { arrivalDate: "invalid" } }, "?scope=profile");
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ success: false, error: { name: "ZodError" } });
      expect(updateMock).not.toHaveBeenCalled();
    });
  });

  describe("PATCH with no year and no eventId", () => {
    it("is 409 EVENT_REQUIRED for camp fields when the configured year has several events", async () => {
      resolveScope.mockResolvedValue(ambiguous);
      const response = await patch({ campYear: { arrivalDate: "2026-08-20" } });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2026 } });
      expect(resolveScope).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, year: 2026 }));
      expect(updateMock).not.toHaveBeenCalled();
      expect(eventUpdateMock).not.toHaveBeenCalled();
    });

    it("lists no draft in a member's 409", async () => {
      resolveScope.mockResolvedValue({ ...ambiguous, candidates: [eventA, eventB, draftC] });
      const response = await patch({ campYear: { isStrike: true } });
      expect(response.status).toBe(409);
      expect(JSON.stringify(await response.json())).not.toContain(draftC.id);
    });

    it("still saves profile fields and attendance history in a year with several events", async () => {
      resolveScope.mockResolvedValue(ambiguous);
      updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: null } });
      const body = { profile: { bio: "x" }, yearsAttended: [2024] };
      expect((await patch(body)).status).toBe(200);
      expect(resolveScope).not.toHaveBeenCalled();
      expect(updateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, body, 2026);
    });

    it.each([
      ["no event", { status: "annual", year: 2026 }],
      ["one event", { status: "event", event: eventA }],
      ["one archived event", { status: "event", event: { ...eventA, status: "archived" } }],
    ])("keeps writing the configured year's annual row for a year with %s", async (_label, resolution) => {
      resolveScope.mockResolvedValue(resolution);
      updateMock.mockResolvedValue({ ok: true, value: { profileId: SELF_PROFILE_ID, year: 2026 } });
      const body = { campYear: { arrivalDate: "2026-08-20" } };
      const response = await patch(body);
      expect(response.status).toBe(200);
      expect(updateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, body, 2026);
      expect(eventUpdateMock).not.toHaveBeenCalled();
      expect(await response.json()).toEqual({ profileId: SELF_PROFILE_ID, year: 2026, eventId: null });
    });

    it("resolves nothing when no camp year is configured", async () => {
      activeYear.mockResolvedValue(null);
      updateMock.mockResolvedValue({ ok: false, code: "validation", error: "Camp year not found" });
      expect((await patch({ campYear: { isStrike: true } })).status).toBe(400);
      expect(resolveScope).not.toHaveBeenCalled();
      expect(updateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { campYear: { isStrike: true } }, null);
    });
  });
});
