import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock @playa-os/db before importing the router so apiKeyAuth uses our stub and the
// handler calls our getDuesStatus stub instead of the real DB.
const validateApiKeyMock = vi.fn();
const getDuesStatusMock = vi.fn();
const listMemberDuesStatusMock = vi.fn();
const listDuesSummaryMock = vi.fn();
const listDuesTypePayorsMock = vi.fn();
const activeYearMock = vi.fn();
const listEventMemberDuesStatusMock = vi.fn();
const listEventDuesPaymentsMock = vi.fn();
const resolveEventScopeMock = vi.fn();
const listEventDuesStatusMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    getDuesStatus: getDuesStatusMock,
    listMemberDuesStatus: listMemberDuesStatusMock,
    listDuesSummary: listDuesSummaryMock,
    listDuesTypePayors: listDuesTypePayorsMock,
    listEventMemberDuesStatus: listEventMemberDuesStatusMock,
    listEventDuesPayments: listEventDuesPaymentsMock,
  };
});

// No-scope requests read the configured active camp year, never the clock (ADR-132).
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: activeYearMock,
}));

vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: resolveEventScopeMock,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));

vi.mock("@playa-os/portal-data/payments/event-dues-status", () => ({
  listEventDuesStatus: listEventDuesStatusMock,
}));

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { duesRouter } = await import("../dues");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");
const { decodeCursor, encodeCursor } = await import("../../../lib/cursor");

duesRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "55555555-5555-4555-8555-555555555555";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };

function duesRow(overrides: Record<string, unknown> = {}) {
  return {
    userId: USER_ID,
    year: 2026,
    paymentStatus: "paid",
    amountOwed: "100",
    amountPaid: "100",
    balance: "0",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  activeYearMock.mockResolvedValue({ year: 2026 });
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["dues:read"],
    plan: "free",
  });
});

describe("GET /dues", () => {
  it("returns a { data, nextCursor } envelope", async () => {
    getDuesStatusMock.mockResolvedValue([duesRow()]);
    const res = await duesRouter.request("/dues", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ data: [duesRow()], nextCursor: null });
  });

  it("nextCursor is null on the last page (fewer than limit+1 rows)", async () => {
    getDuesStatusMock.mockResolvedValue([duesRow(), duesRow({ year: 2025 })]);
    const res = await duesRouter.request("/dues?limit=2", { headers: AUTH_HEADER });
    const body = await res.json();
    expect(body.data).toHaveLength(2);
    expect(body.nextCursor).toBeNull();
  });

  it("emits a nextCursor and trims the +1 row when more pages exist", async () => {
    // Handler asks for limit+1 (=3); the extra row signals another page.
    getDuesStatusMock.mockResolvedValue([duesRow(), duesRow({ year: 2025 }), duesRow({ year: 2024 })]);
    const res = await duesRouter.request("/dues?limit=2", { headers: AUTH_HEADER });
    const body = await res.json();
    expect(body.data).toHaveLength(2);
    expect(body.nextCursor).not.toBeNull();
    expect(decodeCursor(body.nextCursor)).toBe(2);
    // DB was queried with limit+1 and offset 0.
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ limit: 3, offset: 0 }));
  });

  it("passes the paymentStatus filter through to the query", async () => {
    getDuesStatusMock.mockResolvedValue([]);
    await duesRouter.request("/dues?paymentStatus=unpaid", { headers: AUTH_HEADER });
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ paymentStatus: "unpaid" }));
  });

  it("decodes the cursor into the query offset", async () => {
    getDuesStatusMock.mockResolvedValue([]);
    await duesRouter.request(`/dues?limit=10&cursor=${encodeCursor(20)}`, { headers: AUTH_HEADER });
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ limit: 11, offset: 20 }));
  });

  it("rejects an unknown paymentStatus value with 400", async () => {
    const res = await duesRouter.request("/dues?paymentStatus=bogus", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
  });

  it("rejects a malformed cursor with 400", async () => {
    const res = await duesRouter.request("/dues?cursor=not-a-cursor", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
  });

  it("returns 403 without the dues:read scope", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: ORG_ID,
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: [],
      plan: "free",
    });
    const res = await duesRouter.request("/dues", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("GET /dues with an event scope (ADR-132)", () => {
  const EVENT = "33333333-3333-4333-8333-333333333333";
  const event = {
    id: EVENT,
    name: "Burn 2027",
    slug: "burn-2027",
    startDate: "2027-08-29",
    endDate: null,
    status: "published",
  };

  // playa-0i3qp.29: the annual ledger excludes event rows, so a no-param read must resolve the
  // active camp year or an event-year org would read every member as unpaid.
  it("resolves the configured active camp year when neither eventId nor year is sent", async () => {
    getDuesStatusMock.mockResolvedValue([]);
    await duesRouter.request("/dues", { headers: AUTH_HEADER });
    expect(activeYearMock).toHaveBeenCalledWith(ORG_ID);
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2026, eventId: undefined });
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ year: 2026 }));
  });

  it("reads the active year's single event when neither eventId nor year is sent", async () => {
    // The active year's sole event is that year's camp year (#2487 review).
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, startDate: "2026-08-30" } });
    listEventDuesStatusMock.mockResolvedValue([
      { userId: USER_ID, eventId: EVENT, paymentStatus: "paid", amountOwed: "100", amountPaid: "100", balance: "0" },
    ]);
    const res = await duesRouter.request("/dues", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listEventDuesStatusMock).toHaveBeenCalledWith(ORG_ID, EVENT, expect.objectContaining({ offset: 0 }));
    expect(getDuesStatusMock).not.toHaveBeenCalled();
    expect((await res.json()).data[0]).toMatchObject({ eventId: EVENT, year: 2026, paymentStatus: "paid" });
  });

  it("400s a no-param read when no active camp year is configured", async () => {
    activeYearMock.mockResolvedValue(null);
    const res = await duesRouter.request("/dues", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(getDuesStatusMock).not.toHaveBeenCalled();
  });

  it("409s a no-param read when the active camp year matches several events", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2026, candidates: [event] });
    const res = await duesRouter.request("/dues", { headers: AUTH_HEADER });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("EVENT_REQUIRED");
  });

  // The BRC adapter calls dues.list({ userId, year, cursor }) (lib/playaos/member.ts). 2026 has
  // one event per camp, so that call must resolve to the event ledger rather than 409.
  it("serves the BRC adapter's userId + year call from the year's single event without a 409", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    listEventDuesStatusMock.mockResolvedValue([
      { userId: USER_ID, eventId: EVENT, paymentStatus: "partial", amountOwed: "100", amountPaid: "40", balance: "60" },
    ]);
    const res = await duesRouter.request(`/dues?userId=${USER_ID}&year=2026`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2026, eventId: undefined });
    expect(listEventDuesStatusMock).toHaveBeenCalledWith(ORG_ID, EVENT, expect.objectContaining({ userId: USER_ID }));
    expect(getDuesStatusMock).not.toHaveBeenCalled();
    expect((await res.json()).data).toEqual([expect.objectContaining({ userId: USER_ID, paymentStatus: "partial" })]);
  });

  it("reads the annual view for a year with no event", async () => {
    getDuesStatusMock.mockResolvedValue([duesRow()]);
    const res = await duesRouter.request("/dues?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2026, eventId: undefined });
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ year: 2026 }));
    expect(listEventDuesStatusMock).not.toHaveBeenCalled();
  });

  it("reads the event's participants, labels rows with the event year, and paginates", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    listEventDuesStatusMock.mockResolvedValue([
      { userId: USER_ID, eventId: EVENT, paymentStatus: "partial", amountOwed: "100", amountPaid: "40", balance: "60" },
      {
        userId: OTHER_PROFILE_ID,
        eventId: EVENT,
        paymentStatus: "paid",
        amountOwed: "1",
        amountPaid: "1",
        balance: "0",
      },
    ]);
    const res = await duesRouter.request(`/dues?eventId=${EVENT}&paymentStatus=partial&limit=1`, {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    expect(listEventDuesStatusMock).toHaveBeenCalledWith(ORG_ID, EVENT, {
      userId: undefined,
      paymentStatus: "partial",
      limit: 2,
      offset: 0,
    });
    const body = await res.json();
    expect(body.data).toEqual([
      {
        userId: USER_ID,
        eventId: EVENT,
        year: 2027,
        paymentStatus: "partial",
        amountOwed: "100",
        amountPaid: "40",
        balance: "60",
      },
    ]);
    expect(body.nextCursor).not.toBeNull();
    expect(getDuesStatusMock).not.toHaveBeenCalled();
  });

  it("pins a non-admin member to their own row on the event path", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    listEventDuesStatusMock.mockResolvedValue([]);
    await duesRouter.request(`/dues?eventId=${EVENT}`, { headers: AUTH_HEADER });
    expect(listEventDuesStatusMock).toHaveBeenCalledWith(
      ORG_ID,
      EVENT,
      expect.objectContaining({ userId: SELF_PROFILE_ID }),
    );
  });

  it("returns 409 EVENT_REQUIRED for an ambiguous year", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event] });
    const res = await duesRouter.request("/dues?year=2027", { headers: AUTH_HEADER });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("EVENT_REQUIRED");
    expect(getDuesStatusMock).not.toHaveBeenCalled();
  });

  it("returns 404 for an event outside the organization", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT });
    const res = await duesRouter.request(`/dues?eventId=${EVENT}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
    expect(listEventDuesStatusMock).not.toHaveBeenCalled();
  });

  it("rejects an out-of-range year with 400 before any read", async () => {
    const res = await duesRouter.request("/dues?year=1999", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(getDuesStatusMock).not.toHaveBeenCalled();
  });
});

describe("member scoping (PLA-1195)", () => {
  it("returns 401 with an org key but no member token — the unscoped call fails, it does not over-fetch", async () => {
    const res = await duesRouter.request("/dues", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(getDuesStatusMock).not.toHaveBeenCalled();
  });

  it("pins a non-admin member to their own userId even when none is requested", async () => {
    getDuesStatusMock.mockResolvedValue([]);
    await duesRouter.request("/dues", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ userId: SELF_PROFILE_ID }));
  });

  it("returns 403 when a non-admin member asks for someone else's dues", async () => {
    const res = await duesRouter.request(`/dues?userId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(getDuesStatusMock).not.toHaveBeenCalled();
  });

  it("lets an admin list the whole camp (no userId filter)", async () => {
    getDuesStatusMock.mockResolvedValue([]);
    await duesRouter.request("/dues", { headers: AUTH_HEADER });
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ userId: undefined }));
  });
});

describe("admin dues views (PLA-1336)", () => {
  it("returns the member dues status view for the configured active camp year", async () => {
    listMemberDuesStatusMock.mockResolvedValue([{ userId: USER_ID, name: "Ada", year: 2026, hasLoggedIn: true }]);
    const res = await duesRouter.request("/admin/dues/status", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: [{ userId: USER_ID, name: "Ada", year: 2026, hasLoggedIn: true }] });
    expect(activeYearMock).toHaveBeenCalledWith(ORG_ID);
    expect(listMemberDuesStatusMock).toHaveBeenCalledWith(ORG_ID, { year: 2026 });
  });

  it("uses an explicit year without resolving the active year", async () => {
    listDuesSummaryMock.mockResolvedValue([]);
    await duesRouter.request("/admin/dues/summary?year=2025", { headers: AUTH_HEADER });
    expect(activeYearMock).not.toHaveBeenCalled();
    expect(listDuesSummaryMock).toHaveBeenCalledWith(ORG_ID, { year: 2025 });
  });

  it("returns the dues summary view", async () => {
    listDuesSummaryMock.mockResolvedValue([{ duesType: "base_dues", memberCount: 3 }]);
    const res = await duesRouter.request("/admin/dues/summary", { headers: AUTH_HEADER });
    expect(await res.json()).toEqual({ data: [{ duesType: "base_dues", memberCount: 3 }] });
  });

  it("returns dues-type payors for a type and year", async () => {
    listDuesTypePayorsMock.mockResolvedValue([
      { id: "dp-1", userId: USER_ID, name: "Ada", email: null, amount: "100", paidAt: null },
    ]);
    const res = await duesRouter.request("/admin/dues/payors?duesType=base_dues&year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listDuesTypePayorsMock).toHaveBeenCalledWith(ORG_ID, { duesType: "base_dues", year: 2026 });
  });

  it("defaults payors to the configured active camp year when no scope is sent", async () => {
    listDuesTypePayorsMock.mockResolvedValue([]);
    await duesRouter.request("/admin/dues/payors?duesType=base_dues", { headers: AUTH_HEADER });
    expect(activeYearMock).toHaveBeenCalledWith(ORG_ID);
    expect(listDuesTypePayorsMock).toHaveBeenCalledWith(ORG_ID, { duesType: "base_dues", year: 2026 });
  });

  it.each(["/admin/dues/status", "/admin/dues/summary", "/admin/dues/payors?duesType=base_dues"])(
    "400s on %s when no scope is sent and no camp year is configured, never the clock",
    async (path) => {
      activeYearMock.mockResolvedValue(null);
      const res = await duesRouter.request(path, { headers: AUTH_HEADER });
      expect(res.status).toBe(400);
      expect(resolveEventScopeMock).not.toHaveBeenCalled();
      expect(listMemberDuesStatusMock).not.toHaveBeenCalled();
      expect(listDuesSummaryMock).not.toHaveBeenCalled();
      expect(listDuesTypePayorsMock).not.toHaveBeenCalled();
    },
  );

  it("rejects an unknown dues type with 400", async () => {
    const res = await duesRouter.request("/admin/dues/payors?duesType=bogus&year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(listDuesTypePayorsMock).not.toHaveBeenCalled();
  });

  it("returns 403 for a non-admin member", async () => {
    const res = await duesRouter.request("/admin/dues/status", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(res.status).toBe(403);
    expect(listMemberDuesStatusMock).not.toHaveBeenCalled();
  });

  it("returns 401 without a member token", async () => {
    const res = await duesRouter.request("/admin/dues/status", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(listMemberDuesStatusMock).not.toHaveBeenCalled();
  });
});

describe("admin dues views with an event scope (ADR-132)", () => {
  const EVENT_ID = "33333333-3333-4333-8333-333333333333";
  const OTHER_EVENT_ID = "44444444-4444-4444-8444-444444444444";
  const event = {
    id: EVENT_ID,
    name: "Main",
    slug: "main",
    status: "published",
    startDate: "2027-08-29",
    endDate: null,
  };

  beforeEach(() => {
    resolveEventScopeMock.mockReset();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
  });

  it("maps event status rows to the annual contract with the event year, login state and identity", async () => {
    listEventMemberDuesStatusMock.mockResolvedValue([
      {
        orgId: ORG_ID,
        eventId: EVENT_ID,
        userId: USER_ID,
        name: "Ada",
        email: "ada@example.com",
        memberStatus: "active",
        participationStatus: "confirmed",
        attendanceResponse: "attending",
        hasPaidBaseDues: true,
        hasPaidRvDues: false,
        rvType: null,
        totalPaid: "350",
        totalDonations: "0",
        ownsRvShelter: false,
        rvAmperage: null,
        hasLoggedIn: true,
      },
    ]);
    const res = await duesRouter.request(`/admin/dues/status?eventId=${EVENT_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: [
        {
          userId: USER_ID,
          name: "Ada",
          email: "ada@example.com",
          memberStatus: "active",
          year: 2027,
          hasPaidBaseDues: true,
          hasPaidRvDues: false,
          rvType: null,
          totalPaid: "350",
          totalDonations: "0",
          ownsRvShelter: false,
          rvAmperage: null,
          attendanceResponse: "attending",
          hasLoggedIn: true,
          eventId: EVENT_ID,
          participationStatus: "confirmed",
        },
      ],
    });
    expect(activeYearMock).not.toHaveBeenCalled();
    expect(listEventMemberDuesStatusMock).toHaveBeenCalledWith(ORG_ID, EVENT_ID);
    expect(listMemberDuesStatusMock).not.toHaveBeenCalled();
  });

  it("reads the event summary by eventId only and fills in the requested year", async () => {
    listDuesSummaryMock.mockResolvedValue([{ eventId: EVENT_ID, year: null, duesType: "base_dues", memberCount: 2 }]);
    const res = await duesRouter.request("/admin/dues/summary?year=2027", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: [{ eventId: EVENT_ID, year: 2027, duesType: "base_dues", memberCount: 2 }],
    });
    expect(listDuesSummaryMock).toHaveBeenCalledWith(ORG_ID, { eventId: EVENT_ID });
  });

  it("keeps only settled, unrefunded event lines as payors, remapped and sorted by name", async () => {
    const line = {
      eventId: EVENT_ID,
      paymentId: "pay-1",
      email: null,
      paidByName: null,
      description: null,
      duesType: "base_dues",
      lineRefunded: false,
      paymentStatus: "succeeded",
      paymentDate: "2027-05-01T00:00:00Z",
      paymentMethod: "card",
      paymentRefundedAt: null,
      total: "100",
    };
    listEventDuesPaymentsMock.mockResolvedValue([
      { ...line, id: "l-zed", userId: "u-z", name: "Zed" },
      { ...line, id: "l-null", userId: "u-n", name: null },
      { ...line, id: "l-ada", userId: "u-a", name: "Ada" },
      { ...line, id: "l-pending", userId: "u-p", name: "Pending", paymentStatus: "pending" },
      { ...line, id: "l-refund", userId: "u-r", name: "Refunded", paymentRefundedAt: "2027-06-01T00:00:00Z" },
      { ...line, id: "l-line", userId: "u-l", name: "LineRefund", lineRefunded: true },
      // A null flag is excluded too: the annual payor query and event totals require refunded = false.
      { ...line, id: "l-null-flag", userId: "u-f", name: "NullFlag", lineRefunded: null },
    ]);
    const res = await duesRouter.request(`/admin/dues/payors?duesType=base_dues&eventId=${EVENT_ID}`, {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: [
        { id: "l-ada", userId: "u-a", name: "Ada", email: null, amount: "100", paidAt: "2027-05-01T00:00:00Z" },
        { id: "l-zed", userId: "u-z", name: "Zed", email: null, amount: "100", paidAt: "2027-05-01T00:00:00Z" },
        { id: "l-null", userId: "u-n", name: null, email: null, amount: "100", paidAt: "2027-05-01T00:00:00Z" },
      ],
    });
    expect(listEventDuesPaymentsMock).toHaveBeenCalledWith(ORG_ID, EVENT_ID, { duesType: "base_dues" });
    expect(listDuesTypePayorsMock).not.toHaveBeenCalled();
  });

  it("never mixes two same-year events: each eventId reads only its own rows", async () => {
    resolveEventScopeMock.mockImplementation(async ({ eventId }: { eventId: string }) => ({
      status: "event",
      event: { ...event, id: eventId },
    }));
    listEventMemberDuesStatusMock.mockResolvedValue([]);
    await duesRouter.request(`/admin/dues/status?eventId=${EVENT_ID}`, { headers: AUTH_HEADER });
    await duesRouter.request(`/admin/dues/status?eventId=${OTHER_EVENT_ID}`, { headers: AUTH_HEADER });
    expect(listEventMemberDuesStatusMock.mock.calls).toEqual([
      [ORG_ID, EVENT_ID],
      [ORG_ID, OTHER_EVENT_ID],
    ]);
  });

  it("409s with EVENT_REQUIRED when a year matches several events", async () => {
    resolveEventScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [event, { ...event, id: OTHER_EVENT_ID, slug: "regional" }],
    });
    const res = await duesRouter.request("/admin/dues/summary?year=2027", { headers: AUTH_HEADER });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2027 } });
    expect(listDuesSummaryMock).not.toHaveBeenCalled();
  });

  it("404s for an event outside the org", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    const res = await duesRouter.request(`/admin/dues/payors?duesType=base_dues&eventId=${EVENT_ID}`, {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(404);
    expect(listEventDuesPaymentsMock).not.toHaveBeenCalled();
  });

  it.each([
    "/admin/dues/status?eventId=nope",
    "/admin/dues/summary?year=1999",
    "/admin/dues/payors?duesType=base_dues&eventId=nope",
  ])("400s on %s with the standard error envelope, before resolving", async (path) => {
    const res = await duesRouter.request(path, { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "Invalid request parameters", code: "VALIDATION" });
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
  });

  it("400s for an undated event with no year, asking for year", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    const res = await duesRouter.request(`/admin/dues/status?eventId=${EVENT_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "VALIDATION",
      error: "This event has no start date or camp year. Specify year to read it",
      details: { fields: { year: "Required for an event with no start date or camp year" } },
    });
    expect(listEventMemberDuesStatusMock).not.toHaveBeenCalled();
  });

  it("reads an undated event with an explicit year (playa-0i3qp.22)", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    listEventMemberDuesStatusMock.mockResolvedValue([]);
    const res = await duesRouter.request(`/admin/dues/status?eventId=${EVENT_ID}&year=2027`, {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    expect(resolveEventScopeMock).toHaveBeenCalledWith(expect.objectContaining({ eventId: EVENT_ID, year: 2027 }));
    expect(listEventMemberDuesStatusMock).toHaveBeenCalledWith(ORG_ID, EVENT_ID);
  });
});

describe("GET /dues hides draft events from non-admins (ADR-128, playa-0i3qp.11.127)", () => {
  const EVENT = "33333333-3333-4333-8333-333333333333";
  const draft = {
    id: EVENT,
    name: "Burn 2027",
    slug: "burn-2027",
    startDate: "2027-08-29",
    endDate: null,
    status: "draft",
  };

  it("answers a member's draft event like an unknown id", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    const res = await duesRouter.request(`/dues?eventId=${EVENT}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
    expect(listEventDuesStatusMock).not.toHaveBeenCalled();
    expect(getDuesStatusMock).not.toHaveBeenCalled();
  });

  it("reads a member's year whose only event is a draft as the annual year", async () => {
    asMember();
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    getDuesStatusMock.mockResolvedValue([]);
    const res = await duesRouter.request("/dues?year=2027", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listEventDuesStatusMock).not.toHaveBeenCalled();
    expect(getDuesStatusMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ year: 2027 }));
  });

  it("still reads a draft event for an active admin", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    listEventDuesStatusMock.mockResolvedValue([]);
    const res = await duesRouter.request(`/dues?eventId=${EVENT}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listEventDuesStatusMock).toHaveBeenCalledWith(ORG_ID, EVENT, expect.anything());
  });
});
