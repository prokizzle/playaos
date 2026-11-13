import { beforeEach, describe, expect, it, vi } from "vitest";

const { validateApiKey, gatePlan, bootstrap, dashboard, mobile, resolveScope, activeYear, comparisonYear } = vi.hoisted(
  () => ({
    validateApiKey: vi.fn(),
    comparisonYear: vi.fn(),
    resolveScope: vi.fn(),
    activeYear: vi.fn(),
    bootstrap: vi.fn(),
    gatePlan: vi.fn(),
    dashboard: vi.fn(),
    mobile: vi.fn(),
  }),
);
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/auth")>("@playa-os/auth")),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScope,
  getEventCampYear: comparisonYear,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: activeYear }));
vi.mock("@playa-os/portal-data/members/bootstrap", () => ({
  getMemberBootstrap: bootstrap,
  getMemberGatePlan: gatePlan,
  getMemberDashboard: dashboard,
}));
vi.mock("@playa-os/portal-data/members/mobile-dashboard", () => ({
  getMobileMemberDashboard: mobile,
}));
const { memberBootstrapRouter } = await import("../member-bootstrap");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
memberBootstrapRouter.onError(errorHandler);
const ORG_ID = "11111111-1111-4111-8111-111111111111";
const key = { Authorization: "Bearer pk_live_test" };
const profile = {
  id: SELF_PROFILE_ID,
  name: "Member",
  firstName: "Member",
  lastName: "Name",
  email: "member@example.com",
  role: "member",
  isDeveloper: false,
  phone: null,
  emergencyContactName: null,
  emergencyContactPhone: null,
  dietaryRestrictions: [],
  tshirtSize: null,
  profilePhotoPath: null,
  onboardingPasswordDone: true,
  playaName: null,
  homeCity: null,
  bio: null,
  referralCode: "own-referral",
  otherAllergies: null,
  hasEpipen: false,
};
const gates = {
  year: 2026,
  nextGate: "attendance",
  remainingCount: 1,
  totalCount: 1,
  steps: [
    { id: "attendance", status: "pending", skippable: false, requirements: [{ id: "attending", complete: false }] },
  ],
};
const ANNUAL_2026 = { kind: "annual", year: 2026 };
const mobileBody = (role = "member") => ({
  year: 2027,
  failedSections: [],
  profile: {
    id: SELF_PROFILE_ID,
    name: "Me",
    email: null,
    role,
    status: "active",
    playaName: null,
    homeCity: null,
    profilePhotoUrl: null,
    isAttendingThisYear: true,
  },
  hasPaidBaseDues: true,
  payment: null,
  shelter: null,
  upcomingShifts: [],
  unsignedDocumentsCount: 0,
  importantDates: [],
  referralLink: null,
});
const dashboardBody = {
  year: 2026,
  profile,
  gateInput: {
    hasPaidBaseDues: false,
    hasPaidRvDues: false,
    ownsRvShelter: false,
    hasSignedWaiver: false,
    arrivalDate: null,
    departureDate: null,
    rvLengthFt: null,
    rvAmperage: null,
    name: "Member",
    phone: null,
    emergencyContactName: null,
    emergencyContactPhone: null,
    dietaryRestrictions: [],
    dietaryApplicable: true,
    tshirtSize: null,
    tshirtSizeApplicable: true,
    transportMode: null,
    isAdmin: false,
    hasInterviewerSetup: false,
    hasProfilePhoto: false,
  },
  pendingDocuments: [],
  hasShelterAssignment: false,
  upcomingShiftCount: 0,
  importantDates: [],
  upcomingMeetings: [],
  campSettings: {},
  yearsAttended: [],
};
beforeEach(() => {
  vi.clearAllMocks();
  // No legacy mapping by default: the event's year is its start year.
  comparisonYear
    .mockReset()
    .mockImplementation(async (_org: string, event: { startDate: string | null }) =>
      event.startDate ? Number(event.startDate.slice(0, 4)) : null,
    );
  bootstrap.mockReset();
  gatePlan.mockReset().mockResolvedValue(gates);
  dashboard.mockReset().mockResolvedValue(dashboardBody);
  mobile.mockReset().mockResolvedValue(mobileBody());
  asMember();
  validateApiKey.mockResolvedValue({ orgId: ORG_ID, scopes: ["members:read"], keyId: "key-1", plan: "free" });
  activeYear.mockReset().mockResolvedValue({ year: 2026 });
  resolveScope.mockReset().mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  bootstrap.mockResolvedValue({
    year: 2026,
    profile,
    campYear: null,
    confirmedShelterAssignment: null,
    unsignedDocuments: [],
    gates,
  });
});
describe("member bootstrap authorization", () => {
  it.each(["bootstrap", "dashboard", "gates"])("requires a member token for %s", async (operation) => {
    const response = await memberBootstrapRouter.request(`/members/me/${operation}`, { headers: key });
    expect(response.status).toBe(401);
    expect(bootstrap).not.toHaveBeenCalled();
    expect(dashboard).not.toHaveBeenCalled();
  });
  it("pins bootstrap to authenticated profile even when caller supplies another profile query", async () => {
    const response = await memberBootstrapRouter.request("/members/me/bootstrap?profileId=someone-else", {
      headers: { ...key, ...MEMBER_HEADER },
    });
    expect(response.status).toBe(200);
    expect(bootstrap).toHaveBeenCalledWith({ orgId: ORG_ID, profileId: SELF_PROFILE_ID }, ANNUAL_2026);
  });
  it("strips unexpected profile credentials from the response", async () => {
    bootstrap.mockResolvedValue({
      year: 2026,
      profile: { ...profile, calendarFeedToken: "secret" },
      campYear: null,
      confirmedShelterAssignment: null,
      unsignedDocuments: [],
      gates,
    });
    const response = await memberBootstrapRouter.request("/members/me/bootstrap", {
      headers: { ...key, ...MEMBER_HEADER },
    });
    expect(response.status).toBe(200);
    expect((await response.json()).profile).not.toHaveProperty("calendarFeedToken");
  });
  it("does not turn a gate read failure into empty documents", async () => {
    bootstrap.mockRejectedValue(new Error("document database unavailable"));
    const response = await memberBootstrapRouter.request("/members/me/bootstrap", {
      headers: { ...key, ...MEMBER_HEADER },
    });
    expect(response.status).toBe(500);
  });
});

it.each(["member", "admin"] as const)(
  "pins the mobile briefing for %s regardless of supplied profile/org",
  async (role) => {
    asMember(role);
    mobile.mockResolvedValue(mobileBody(role));
    const response = await memberBootstrapRouter.request(
      "/members/me/mobile-dashboard?dateFrom=2027-08-19&profileId=other&orgId=other",
      { headers: { ...key, ...MEMBER_HEADER } },
    );
    expect(response.status).toBe(200);
    expect(mobile).toHaveBeenCalledWith(ORG_ID, SELF_PROFILE_ID, "2027-08-19", ANNUAL_2026);
  },
);
it("requires a member and a valid calendar cutoff for mobile briefing", async () => {
  expect(
    (await memberBootstrapRouter.request("/members/me/mobile-dashboard?dateFrom=2027-08-19", { headers: key })).status,
  ).toBe(401);
  expect(
    (
      await memberBootstrapRouter.request("/members/me/mobile-dashboard?dateFrom=2027-02-30", {
        headers: { ...key, ...MEMBER_HEADER },
      })
    ).status,
  ).toBe(400);
  expect(mobile).not.toHaveBeenCalled();
});

it("returns only the acting member gate plan and forbids caching it", async () => {
  const response = await memberBootstrapRouter.request("/members/me/gates?profileId=other&orgId=other", {
    headers: { ...key, ...MEMBER_HEADER },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ...gates, eventId: null });
  expect(bootstrap).not.toHaveBeenCalled();
  expect(gatePlan).toHaveBeenCalledWith({ orgId: ORG_ID, profileId: SELF_PROFILE_ID }, ANNUAL_2026);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});
it("embeds the same canonical plan in uncached bootstrap", async () => {
  const response = await memberBootstrapRouter.request("/members/me/bootstrap", {
    headers: { ...key, ...MEMBER_HEADER },
  });
  expect((await response.json()).gates).toEqual({ ...gates, eventId: null });
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});
it("fails the gate read closed when canonical records are unavailable", async () => {
  gatePlan.mockRejectedValue(new Error("database unavailable"));
  expect(
    (await memberBootstrapRouter.request("/members/me/gates", { headers: { ...key, ...MEMBER_HEADER } })).status,
  ).toBe(500);
});

it("preserves external-only document URLs in the bootstrap contract", async () => {
  bootstrap.mockResolvedValue({
    year: 2026,
    profile,
    campYear: null,
    confirmedShelterAssignment: null,
    gates,
    unsignedDocuments: [
      {
        id: "external",
        name: "Terms",
        description: null,
        content: null,
        filePath: null,
        externalUrl: "https://terms.example/agreement",
      },
    ],
  });
  const response = await memberBootstrapRouter.request("/members/me/bootstrap", {
    headers: { ...key, ...MEMBER_HEADER },
  });
  expect(response.status).toBe(200);
  expect((await response.json()).unsignedDocuments[0].externalUrl).toBe("https://terms.example/agreement");
});

it("keeps the event's disabled dietary and shirt-size requirements in the dashboard gate input", async () => {
  dashboard.mockResolvedValue({
    ...dashboardBody,
    gateInput: { ...dashboardBody.gateInput, dietaryApplicable: false, tshirtSizeApplicable: false },
  });
  const response = await memberBootstrapRouter.request("/members/me/dashboard", {
    headers: { ...key, ...MEMBER_HEADER },
  });
  expect(response.status).toBe(200);
  expect((await response.json()).gateInput).toMatchObject({ dietaryApplicable: false, tshirtSizeApplicable: false });
});

const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FOREIGN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const eventA = {
  id: EVENT_A,
  name: "Burn A",
  slug: "burn-a",
  status: "published",
  startDate: "2026-08-25",
  endDate: "2026-09-02",
};
const DRAFT = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const draftEvent = { ...eventA, id: DRAFT, name: "Draft", slug: "draft", status: "draft" };
const scoped = [
  ["gates", "/members/me/gates", gatePlan, (scope: unknown) => [{ orgId: ORG_ID, profileId: SELF_PROFILE_ID }, scope]],
  [
    "bootstrap",
    "/members/me/bootstrap",
    bootstrap,
    (scope: unknown) => [{ orgId: ORG_ID, profileId: SELF_PROFILE_ID }, scope],
  ],
  [
    "dashboard",
    "/members/me/dashboard",
    dashboard,
    (scope: unknown) => [{ orgId: ORG_ID, profileId: SELF_PROFILE_ID }, scope],
  ],
  [
    "mobile-dashboard",
    "/members/me/mobile-dashboard?dateFrom=2026-08-19",
    mobile,
    (scope: unknown) => [ORG_ID, SELF_PROFILE_ID, "2026-08-19", scope],
  ],
] as const;
const get = (path: string, query: string) =>
  memberBootstrapRouter.request(`${path}${path.includes("?") ? "&" : "?"}${query}`, {
    headers: { ...key, ...MEMBER_HEADER },
  });

describe.each(scoped)("%s event scope (ADR-132)", (_name, path, loader, args) => {
  it("reads an explicit eventId's event and reports it", async () => {
    resolveScope.mockResolvedValue({ status: "event", event: eventA });
    const response = await get(path, `eventId=${EVENT_A}`);
    expect(response.status).toBe(200);
    expect(resolveScope).toHaveBeenCalledWith({ orgId: ORG_ID, year: undefined, eventId: EVENT_A });
    expect(loader).toHaveBeenCalledWith(...args({ kind: "event", eventId: EVENT_A, year: 2026 }));
    expect((await response.json()).eventId).toBe(EVENT_A);
  });

  it("reads an eventId-only event at its mapped camp year, not its start year (#2476)", async () => {
    // Mapped to camp year 2026 but starting in 2027: the scope's year, which picks the event-less
    // documents the gate needs signed, must be 2026, as getEventCampYear and the portal read it.
    resolveScope.mockResolvedValue({ status: "event", event: { ...eventA, startDate: "2027-01-02" } });
    comparisonYear.mockResolvedValueOnce(2026);
    const response = await get(path, `eventId=${EVENT_A}`);
    expect(response.status).toBe(200);
    expect(comparisonYear).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ id: EVENT_A, startDate: "2027-01-02" }),
    );
    expect(loader).toHaveBeenCalledWith(...args({ kind: "event", eventId: EVENT_A, year: 2026 }));
  });

  it("reads the active year's sole mapped event at its mapped year when no scope is sent (#2487 review, playa-0i3qp.11.112)", async () => {
    // Active year 2027 resolves the sole event that starts in 2027 but is mapped to 2026: the read
    // still needs 2026's reusable documents, as the bulk readiness gate does.
    activeYear.mockResolvedValue({ year: 2027 });
    resolveScope.mockResolvedValue({ status: "event", event: { ...eventA, startDate: "2027-01-02" } });
    comparisonYear.mockResolvedValue(2026);
    const response = await get(path, "");
    expect(response.status).toBe(200);
    expect(loader).toHaveBeenCalledWith(...args({ kind: "event", eventId: EVENT_A, year: 2026 }));
  });

  it("reads a mapped event at its storage year even when year names its start year (#2476)", async () => {
    // eventMatchesYear accepts year=2027 for an event mapped to 2026 that starts in 2027. The read must
    // still pick 2026's event-less documents, the ones the bulk readiness gate requires
    // (resolveOptionalEventStorageYear's rule; the general rule is playa-0i3qp.11.112).
    resolveScope.mockResolvedValue({ status: "event", event: { ...eventA, startDate: "2027-01-02" } });
    comparisonYear.mockResolvedValueOnce(2026);
    const response = await get(path, `eventId=${EVENT_A}&year=2027`);
    expect(response.status).toBe(200);
    expect(loader).toHaveBeenCalledWith(...args({ kind: "event", eventId: EVENT_A, year: 2026 }));
  });

  it("keeps an explicit year for an undated event with no camp-year mapping", async () => {
    resolveScope.mockResolvedValue({ status: "event", event: { ...eventA, startDate: null } });
    comparisonYear.mockResolvedValueOnce(null);
    const response = await get(path, `eventId=${EVENT_A}&year=2026`);
    expect(response.status).toBe(200);
    expect(loader).toHaveBeenCalledWith(...args({ kind: "event", eventId: EVENT_A, year: 2026 }));
  });

  it("resolves an unambiguous year to its one event", async () => {
    resolveScope.mockResolvedValue({ status: "event", event: eventA });
    const response = await get(path, "year=2026");
    expect(response.status).toBe(200);
    expect(resolveScope).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2026, eventId: undefined });
    expect(loader).toHaveBeenCalledWith(...args({ kind: "event", eventId: EVENT_A, year: 2026 }));
  });

  it("uses the configured camp year with no scope, never the clock", async () => {
    const response = await get(path, "");
    expect(response.status).toBe(200);
    expect(resolveScope).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2026, eventId: undefined });
    expect(loader).toHaveBeenCalledWith(...args(ANNUAL_2026));
    expect((await response.json()).eventId).toBeNull();
  });

  it("is 409 EVENT_REQUIRED for a year with two events, reading nothing", async () => {
    resolveScope.mockResolvedValue({
      status: "event_required",
      year: 2026,
      candidates: [eventA, { ...eventA, id: FOREIGN, slug: "burn-b" }],
    });
    const response = await get(path, "year=2026");
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2026 } });
    expect(loader).not.toHaveBeenCalled();
  });

  it("is 404 for another org's event", async () => {
    resolveScope.mockResolvedValue({ status: "event_not_found", eventId: FOREIGN });
    expect((await get(path, `eventId=${FOREIGN}`)).status).toBe(404);
    expect(loader).not.toHaveBeenCalled();
  });

  it("is 400 for an admin when the year disagrees with eventId", async () => {
    asAdmin();
    resolveScope.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_A, year: 2025 });
    expect((await get(path, `eventId=${EVENT_A}&year=2025`)).status).toBe(400);
    expect(loader).not.toHaveBeenCalled();
  });

  // playa-0i3qp.11.126: the mismatch carries no event status, so a 400 could confirm a hidden draft.
  it("is 404 for a member when the year disagrees with eventId", async () => {
    resolveScope.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_A, year: 2025 });
    expect((await get(path, `eventId=${EVENT_A}&year=2025`)).status).toBe(404);
    expect(loader).not.toHaveBeenCalled();
  });

  describe("drafts are admin-only (ADR-128, playa-0i3qp.11.126)", () => {
    it("reads the configured year's one published event for a member when a draft sits beside it", async () => {
      resolveScope.mockResolvedValue({ status: "event_required", year: 2026, candidates: [draftEvent, eventA] });
      const response = await get(path, "");
      expect(response.status).toBe(200);
      expect(loader).toHaveBeenCalledWith(...args({ kind: "event", eventId: EVENT_A, year: 2026 }));
      expect((await response.json()).eventId).toBe(EVENT_A);
    });

    it("reads the annual year for a member when the year's only event is a draft", async () => {
      resolveScope.mockResolvedValue({ status: "event", event: draftEvent });
      const response = await get(path, "year=2026");
      expect(response.status).toBe(200);
      expect(loader).toHaveBeenCalledWith(...args(ANNUAL_2026));
    });

    it("is 409 without the draft for a member when several published events remain", async () => {
      const eventB = { ...eventA, id: FOREIGN, slug: "burn-b" };
      resolveScope.mockResolvedValue({
        status: "event_required",
        year: 2026,
        candidates: [draftEvent, eventA, eventB],
      });
      const response = await get(path, "year=2026");
      expect(response.status).toBe(409);
      const body = await response.json();
      expect(body.details.candidates.map((candidate: { id: string }) => candidate.id)).toEqual([EVENT_A, FOREIGN]);
      expect(JSON.stringify(body)).not.toContain(DRAFT);
      expect(loader).not.toHaveBeenCalled();
    });

    it("is 404 for a member's explicit draft eventId", async () => {
      resolveScope.mockResolvedValue({ status: "event", event: draftEvent });
      const response = await get(path, `eventId=${DRAFT}`);
      expect(response.status).toBe(404);
      expect(loader).not.toHaveBeenCalled();
    });

    it("still reads a draft for an active admin, and keeps the year ambiguous", async () => {
      asAdmin();
      resolveScope.mockResolvedValue({ status: "event", event: draftEvent });
      expect((await get(path, `eventId=${DRAFT}`)).status).toBe(200);
      expect(loader).toHaveBeenCalledWith(...args({ kind: "event", eventId: DRAFT, year: 2026 }));
      resolveScope.mockResolvedValue({ status: "event_required", year: 2026, candidates: [draftEvent, eventA] });
      expect((await get(path, "")).status).toBe(409);
    });
  });

  it("is 400 with no scope when no camp year is configured", async () => {
    activeYear.mockResolvedValue(null);
    expect((await get(path, "")).status).toBe(400);
    expect(resolveScope).not.toHaveBeenCalled();
    expect(loader).not.toHaveBeenCalled();
  });

  it("is 400 for a malformed eventId", async () => {
    expect((await get(path, "eventId=not-a-uuid")).status).toBe(400);
    expect(loader).not.toHaveBeenCalled();
  });
});
