import type { NextRequest } from "next/server";

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetAuthenticatedUser,
  mockGetActiveYear,
  mockProfilesFindFirst,
  mockCampYearsFindFirst,
  mockShiftFindFirst,
  mockSignupFindFirst,
  mockSignupFindMany,
  mockInsertValues,
  mockSignUpMemberForShift,
  mockDeleteWhere,
  selectResults,
  queryConditions,
  requestHeaders,
  mockResolveEventContextSelection,
  mockResolveEventScope,
  mockLoadEventComparisonYear,
  mockLoadShiftEventParticipation,
  mockLoadWindowRequirement,
} = vi.hoisted(() => ({
  mockGetAuthenticatedUser: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockProfilesFindFirst: vi.fn(),
  mockCampYearsFindFirst: vi.fn(),
  mockShiftFindFirst: vi.fn(),
  mockSignupFindFirst: vi.fn(),
  mockSignupFindMany: vi.fn(),
  mockInsertValues: vi.fn(),
  mockSignUpMemberForShift: vi.fn(),
  mockDeleteWhere: vi.fn(),
  selectResults: [] as unknown[][],
  queryConditions: [] as unknown[],
  requestHeaders: new Map<string, string>(),
  mockResolveEventContextSelection: vi.fn(),
  mockResolveEventScope: vi.fn(),
  mockLoadEventComparisonYear: vi.fn(),
  mockLoadShiftEventParticipation: vi.fn(),
  mockLoadWindowRequirement: vi.fn(),
}));

// The real event-scope resolution (apps/portal/src/lib/request-event-scope.ts) runs over these:
// the header portal middleware forwards, the event lookup, and the configured-year rule.
vi.mock("next/headers", () => ({ headers: async () => new Headers([...requestHeaders]) }));
vi.mock("@playa-os/portal-auth", () => ({
  resolveEventContextSelection: (...args: unknown[]) => mockResolveEventContextSelection(...args),
  resolveEventContextAccess: vi.fn(),
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: (...args: unknown[]) => mockResolveEventScope(...args),
}));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventComparisonYear: (...args: unknown[]) => mockLoadEventComparisonYear(...args),
}));
vi.mock("@playa-os/portal-data/shifts/event-participation", () => ({
  loadShiftEventParticipation: (...args: unknown[]) => mockLoadShiftEventParticipation(...args),
}));

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: (...args: unknown[]) => mockGetAuthenticatedUser(...args),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

vi.mock("@playa-os/portal-data/shifts/signup-guards", () => ({
  signUpMemberForShift: (...args: unknown[]) => mockSignUpMemberForShift(...args),
  loadEventAttendanceWindowRequirement: (...args: unknown[]) => mockLoadWindowRequirement(...args),
  hasAttendanceWindow: (w: { arrivalDate: string | null; departureDate: string | null } | null) =>
    !!w?.arrivalDate && !!w.departureDate,
  isEligibleForShiftDate: (d: string, a: string | null, dep: string | null) => {
    if (!a && !dep) return true;
    const date = new Date(d);
    if (a && date < new Date(a)) return false;
    if (dep && date > new Date(dep)) return false;
    return true;
  },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (...args: unknown[]) => mockGetActiveYear(...args),
}));

vi.mock("@playa-os/db/client", () => {
  function makeSelectChain() {
    const chain: Record<string, unknown> = {};
    const resolveNext = () => Promise.resolve(selectResults.shift() ?? []);

    chain.from = vi.fn(() => chain);
    chain.leftJoin = vi.fn((_table: unknown, on: unknown) => {
      queryConditions.push(on);
      return chain;
    });
    chain.where = vi.fn((where: unknown) => {
      queryConditions.push(where);
      return chain;
    });
    chain.orderBy = vi.fn(() => chain);
    chain.groupBy = vi.fn(() => chain);
    chain.for = vi.fn(() => chain);
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for Drizzle query chains
    chain.then = (resolve: (v: unknown[]) => unknown, reject: (e: unknown) => unknown) =>
      resolveNext().then(resolve, reject);

    return chain;
  }

  const dbLike = {
    select: vi.fn(() => makeSelectChain()),
    insert: vi.fn(() => ({ values: (...args: unknown[]) => mockInsertValues(...args) })),
    delete: vi.fn(() => ({ where: (...args: unknown[]) => mockDeleteWhere(...args) })),
    query: {
      profiles: { findFirst: (...args: unknown[]) => mockProfilesFindFirst(...args) },
      memberCampYears: { findFirst: (...args: unknown[]) => mockCampYearsFindFirst(...args) },
      shifts: { findFirst: (...args: unknown[]) => mockShiftFindFirst(...args) },
      shiftSignups: {
        findFirst: (...args: unknown[]) => mockSignupFindFirst(...args),
        findMany: (...args: unknown[]) => mockSignupFindMany(...args),
      },
    },
  };

  return {
    dbAdmin: {
      ...dbLike,
      // POST runs its capacity check + insert inside a FOR UPDATE transaction;
      // the tx exposes the same select/insert/query surface as dbAdmin.
      transaction: async (fn: (tx: typeof dbLike) => unknown) => fn(dbLike),
    },
  };
});

const { DELETE, GET, POST } = await import("./route");

function makeRequest(method: string, path = "/api/member/shifts", body?: Record<string, unknown>): NextRequest {
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: body ? JSON.stringify(body) : undefined,
  }) as unknown as NextRequest;
}

function mockMemberAuth() {
  mockGetAuthenticatedUser.mockResolvedValue({
    user: {
      id: "member-1",
      orgId: "org-1",
      role: "member",
      email: "member@example.com",
    },
    error: null,
  });
}

const EVENT_A = { id: "event-a", name: "Burn A", slug: "burn-a", startDate: "2026-08-24", endDate: "2026-09-01" };
const EVENT_B = { id: "event-b", name: "Burn B", slug: "burn-b", startDate: "2026-05-01", endDate: "2026-05-04" };
const published = (event: typeof EVENT_A, timezone: string | null = "America/Los_Angeles") => ({
  ...event,
  status: "published",
  timezone,
});

function setDefaultMemberContext() {
  requestHeaders.clear();
  mockGetActiveYear.mockResolvedValue({ year: 2026, orgId: "org-1", status: "active" });
  // A configured year with no event: the annual path.
  mockResolveEventScope.mockResolvedValue({ status: "annual", year: 2026 });
  mockResolveEventContextSelection.mockResolvedValue(null);
  mockLoadEventComparisonYear.mockResolvedValue(2026);
  // The event's ShelterManagement is off unless a test turns it on.
  mockLoadWindowRequirement.mockResolvedValue(false);
  mockProfilesFindFirst.mockResolvedValue({ id: "member-1", status: "active" });
  mockCampYearsFindFirst.mockResolvedValue({ arrivalDate: "2026-08-25", departureDate: "2026-09-05" });
}

/** Select `eventId` the way portal middleware does for `?eventId=`, Bearer requests included. */
function selectEvent(event: ReturnType<typeof published> | null, eventId = event?.id ?? "event-x") {
  requestHeaders.set("x-playaos-event-id", eventId);
  mockResolveEventContextSelection.mockImplementation(async (_actor: unknown, selection: { eventId: string }) =>
    event && selection.eventId === event.id ? event : null,
  );
}

/** Every where/join condition the route built, compiled so tests can read the SQL and params. */
function compiledConditions() {
  const dialect = new PgDialect();
  return queryConditions.filter(Boolean).map((condition) => dialect.sqlToQuery(condition as SQL));
}

const AVAILABLE_SHIFT = {
  id: "shift-a",
  shiftDate: "2026-08-30",
  startTime: "09:00",
  endTime: "12:00",
  maxSlots: null,
  shiftTypeId: null,
  shiftTypeName: null,
  shiftTypeDescription: null,
};

describe("GET /api/member/shifts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectResults.length = 0;
    queryConditions.length = 0;
    mockMemberAuth();
    setDefaultMemberContext();
    mockSignupFindMany.mockResolvedValue([{ shiftId: "shift-signed" }]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns 401 when unauthenticated", async () => {
    mockGetAuthenticatedUser.mockResolvedValue({ user: null, error: "Invalid or expired token", status: 401 });

    const res = await GET(makeRequest("GET"));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Invalid or expired token" });
  });

  it("marks available shifts with capacity, signup, and attendance eligibility", async () => {
    selectResults.push(
      [
        {
          id: "shift-signed",
          shiftDate: "2026-08-30",
          startTime: "09:00",
          endTime: "12:00",
          maxSlots: 2,
          shiftTypeId: "type-1",
          shiftTypeName: "Kitchen",
          shiftTypeDescription: "Breakfast prep",
        },
        {
          id: "shift-outside-window",
          shiftDate: "2026-09-06",
          startTime: "13:00",
          endTime: "15:00",
          maxSlots: null,
          shiftTypeId: null,
          shiftTypeName: null,
          shiftTypeDescription: null,
        },
      ],
      [{ shiftId: "shift-signed", cnt: 2 }],
    );

    const res = await GET(makeRequest("GET", "/api/member/shifts?date=2026-08-30"));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.profile).toEqual({
      arrivalDate: "2026-08-25",
      departureDate: "2026-09-05",
      status: "active",
    });
    expect(body.shifts).toEqual([
      expect.objectContaining({
        id: "shift-signed",
        currentSignups: 2,
        maxSlots: 2,
        isFull: true,
        isSignedUp: true,
        isEligible: true,
        type: { id: "type-1", name: "Kitchen", description: "Breakfast prep" },
      }),
      expect.objectContaining({
        id: "shift-outside-window",
        currentSignups: 0,
        maxSlots: null,
        isFull: false,
        isSignedUp: false,
        isEligible: false,
        type: null,
      }),
    ]);
  });

  it("reads the configured year's annual shifts, never the server clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-03-01T12:00:00Z"));
    selectResults.push([AVAILABLE_SHIFT], []);

    const res = await GET(makeRequest("GET", "/api/member/shifts?date=2026-08-01"));

    expect(res.status).toBe(200);
    const year = compiledConditions().find(({ sql }) => sql.includes('"shifts"."year"'));
    expect(year?.params).toContain(2026);
    expect(year?.params).not.toContain(2031);
    expect(mockCampYearsFindFirst).toHaveBeenCalled();
    expect(mockLoadShiftEventParticipation).not.toHaveBeenCalled();
  });

  it("reads no draft event's shifts when the year resolves to annual", async () => {
    // A draft event of 2026 is hidden from members, so the year resolves to the annual path. The
    // draft's shifts carry year 2026 too; the annual read must still exclude them (playa-0i3qp.11.100).
    selectResults.push([AVAILABLE_SHIFT], []);

    const res = await GET(makeRequest("GET", "/api/member/shifts?date=2026-08-01"));

    expect(res.status).toBe(200);
    const year = compiledConditions().find(({ sql }) => sql.includes('"shifts"."year"'));
    expect(year?.sql).toContain('"shifts"."event_id" is null');
    expect(year?.params).toContain(2026);
  });

  it("keeps an empty list when no camp year is configured", async () => {
    mockGetActiveYear.mockResolvedValue(null);

    const res = await GET(makeRequest("GET"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ shifts: [] });
  });

  it("reads only the selected event's shifts, not a same-year event's", async () => {
    selectEvent(published(EVENT_A));
    mockLoadShiftEventParticipation.mockResolvedValue({
      arrivalDate: "2026-08-25",
      departureDate: "2026-09-01",
      participates: true,
    });
    selectResults.push([AVAILABLE_SHIFT], []);

    const res = await GET(makeRequest("GET", "/api/member/shifts?eventId=event-a&date=2026-08-01"));

    expect(res.status).toBe(200);
    expect(mockLoadShiftEventParticipation).toHaveBeenCalledWith(expect.anything(), "org-1", "event-a", "member-1");
    expect(mockCampYearsFindFirst).not.toHaveBeenCalled();
    const shiftFilter = compiledConditions().find(({ sql }) => sql.includes('"shifts"."is_published"'));
    expect(shiftFilter?.sql).toContain('"shifts"."event_id"');
    expect(shiftFilter?.sql).not.toContain('"shifts"."year"');
    expect(shiftFilter?.params).toContain("event-a");
    expect(shiftFilter?.params).not.toContain("event-b");
    const body = await res.json();
    expect(body.profile).toEqual({ arrivalDate: "2026-08-25", departureDate: "2026-09-01", status: "active" });
    expect(body.shifts[0]).toEqual(expect.objectContaining({ id: "shift-a", isEligible: true }));
  });

  it("marks the event's shifts ineligible for a member who does not participate in it", async () => {
    selectEvent(published(EVENT_A));
    mockLoadShiftEventParticipation.mockResolvedValue({ arrivalDate: null, departureDate: null, participates: false });
    selectResults.push([AVAILABLE_SHIFT], []);

    const res = await GET(makeRequest("GET", "/api/member/shifts?eventId=event-a&date=2026-08-01"));

    expect((await res.json()).shifts[0].isEligible).toBe(false);
  });

  it.each([
    [true, false],
    [false, true],
  ])(
    "with the event's ShelterManagement %s, a participant with no travel dates is eligible: %s",
    async (required, eligible) => {
      // The signup guard refuses a ShelterManagement event's signup without both dates; the list agrees.
      selectEvent(published(EVENT_A));
      mockLoadWindowRequirement.mockResolvedValue(required);
      mockLoadShiftEventParticipation.mockResolvedValue({ arrivalDate: null, departureDate: null, participates: true });
      selectResults.push([AVAILABLE_SHIFT], []);

      const res = await GET(makeRequest("GET", "/api/member/shifts?eventId=event-a&date=2026-08-01"));

      expect(mockLoadWindowRequirement).toHaveBeenCalledWith("org-1", "event-a");
      expect((await res.json()).shifts[0].isEligible).toBe(eligible);
    },
  );

  it("keeps travel dates optional on the annual path", async () => {
    mockCampYearsFindFirst.mockResolvedValue({ arrivalDate: null, departureDate: null });
    mockLoadWindowRequirement.mockResolvedValue(true);
    selectResults.push([AVAILABLE_SHIFT], []);

    const res = await GET(makeRequest("GET", "/api/member/shifts?date=2026-08-01"));

    expect(mockLoadWindowRequirement).not.toHaveBeenCalled();
    expect((await res.json()).shifts[0].isEligible).toBe(true);
  });

  it("scopes my-shifts to the selected event", async () => {
    selectEvent(published(EVENT_A));
    mockLoadShiftEventParticipation.mockResolvedValue({ arrivalDate: null, departureDate: null, participates: true });
    selectResults.push([]);

    const res = await GET(makeRequest("GET", "/api/member/shifts?eventId=event-a&type=my-shifts"));

    expect(res.status).toBe(200);
    const conditions = compiledConditions();
    expect(
      conditions.some(({ sql, params }) => sql.includes('"shifts"."event_id"') && params.includes("event-a")),
    ).toBe(true);
    expect(
      conditions.some(({ sql, params }) => sql.includes('"shift_signups"."event_id"') && params.includes("event-a")),
    ).toBe(true);
  });

  it("returns 409 with the candidates when the configured year has several events", async () => {
    mockResolveEventScope.mockResolvedValue({ status: "event_required", year: 2026, candidates: [EVENT_A, EVENT_B] });
    mockResolveEventContextSelection.mockImplementation(async (_actor: unknown, selection: { eventId: string }) =>
      selection.eventId === "event-a" ? published(EVENT_A) : published(EVENT_B),
    );

    const res = await GET(makeRequest("GET"));

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("EVENT_REQUIRED");
    expect(body.details.candidates.map((c: { id: string }) => c.id)).toEqual(["event-a", "event-b"]);
    expect(mockProfilesFindFirst).not.toHaveBeenCalled();
  });

  it("returns 404 for a foreign or unknown eventId", async () => {
    selectEvent(null, "foreign-event");

    const res = await GET(makeRequest("GET", "/api/member/shifts?eventId=foreign-event"));

    expect(res.status).toBe(404);
    expect(mockProfilesFindFirst).not.toHaveBeenCalled();
  });

  it("returns 404 for a draft event: members only use published events", async () => {
    selectEvent({ ...published(EVENT_A), status: "draft" });

    const res = await GET(makeRequest("GET", "/api/member/shifts?eventId=event-a"));

    expect(res.status).toBe(404);
  });
});

describe("POST /api/member/shifts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectResults.length = 0;
    mockMemberAuth();
    setDefaultMemberContext();
    mockSignUpMemberForShift.mockResolvedValue(undefined);
  });

  it("signs up for the selected event with its timezone", async () => {
    selectEvent(published(EVENT_A));

    const res = await POST(makeRequest("POST", "/api/member/shifts?eventId=event-a", { shiftId: "shift-1" }));

    expect(res.status).toBe(201);
    expect(mockSignUpMemberForShift).toHaveBeenCalledWith({
      orgId: "org-1",
      targetProfileId: "member-1",
      actorProfileId: "member-1",
      shiftId: "shift-1",
      eventId: "event-a",
      timeZone: "America/Los_Angeles",
    });
    expect(mockResolveEventContextSelection).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", profileId: "member-1" }),
      expect.objectContaining({ eventId: "event-a" }),
      "mutate_own",
    );
  });

  it("returns 404 without signing up when event access denies mutate_own for the selected event", async () => {
    // A participant of a same-year event B only: event A is readable, but access refuses a write to it.
    requestHeaders.set("x-playaos-event-id", "event-a");
    mockResolveEventContextSelection.mockImplementation(
      async (_actor: unknown, selection: { eventId: string }, operation: string) =>
        selection.eventId === "event-a" && operation !== "mutate_own" ? published(EVENT_A) : null,
    );

    const res = await POST(makeRequest("POST", "/api/member/shifts?eventId=event-a", { shiftId: "shift-1" }));

    expect(res.status).toBe(404);
    expect(mockResolveEventContextSelection).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ eventId: "event-a" }),
      "mutate_own",
    );
    expect(mockSignUpMemberForShift).not.toHaveBeenCalled();
  });

  it("returns 403 when the member passes event access but fails signup eligibility", async () => {
    // Access allows the write; the shared guard then refuses, e.g. no participation in event A.
    selectEvent(published(EVENT_A));
    mockSignUpMemberForShift.mockRejectedValue(new ForbiddenError("You are not participating in this event"));

    const res = await POST(makeRequest("POST", "/api/member/shifts?eventId=event-a", { shiftId: "shift-1" }));

    expect(res.status).toBe(403);
    expect(mockSignUpMemberForShift).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-a" }));
  });

  it("returns 404 when the selected event has no timezone", async () => {
    selectEvent(published(EVENT_A, null));

    const res = await POST(makeRequest("POST", "/api/member/shifts?eventId=event-a", { shiftId: "shift-1" }));

    expect(res.status).toBe(404);
    expect(mockSignUpMemberForShift).not.toHaveBeenCalled();
  });

  it("returns 404 for a foreign eventId without signing up", async () => {
    selectEvent(null, "foreign-event");

    const res = await POST(makeRequest("POST", "/api/member/shifts?eventId=foreign-event", { shiftId: "shift-1" }));

    expect(res.status).toBe(404);
    expect(mockSignUpMemberForShift).not.toHaveBeenCalled();
  });

  it("returns 409 EVENT_REQUIRED when the configured year has several events", async () => {
    mockResolveEventScope.mockResolvedValue({ status: "event_required", year: 2026, candidates: [EVENT_A, EVENT_B] });
    mockResolveEventContextSelection.mockImplementation(async (_actor: unknown, selection: { eventId: string }) =>
      selection.eventId === "event-a" ? published(EVENT_A) : published(EVENT_B),
    );

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));

    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("EVENT_REQUIRED");
    expect(mockSignUpMemberForShift).not.toHaveBeenCalled();
  });

  it("keeps the 422 contract when no camp year is configured", async () => {
    // The annual path: the route defers to the guard, which owns "No active camp year".
    mockGetActiveYear.mockResolvedValue(null);
    mockSignUpMemberForShift.mockRejectedValue(new ValidationError("No active camp year"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));

    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "No active camp year" });
    expect(mockSignUpMemberForShift).toHaveBeenCalledWith({
      orgId: "org-1",
      targetProfileId: "member-1",
      actorProfileId: "member-1",
      shiftId: "shift-1",
    });
  });

  // The guard sequence lives in packages/portal-data/src/shifts/signup-guards.test.ts.
  // This route is an HTTP adapter, so what it owns is the identity it passes down and
  // the status code each typed error maps to — codes this endpoint returned before the
  // logic was extracted, and which external callers depend on.
  it("signs up an active member and returns 201", async () => {
    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true });
    // The annual path carries the year the route's scope resolved; the guard does not re-read it
    // (playa-0i3qp.11.27).
    expect(mockSignUpMemberForShift).toHaveBeenCalledWith({
      orgId: "org-1",
      targetProfileId: "member-1",
      actorProfileId: "member-1",
      shiftId: "shift-1",
      annualYear: 2026,
    });
  });

  it("returns 400 for an event-tagged shift on the annual path, without writing", async () => {
    mockSignUpMemberForShift.mockRejectedValue(
      new ValidationError("This shift belongs to an event. Choose the event to sign up for it"),
    );

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));

    expect(res.status).toBe(400);
    expect(mockSignUpMemberForShift).toHaveBeenCalledWith(expect.objectContaining({ annualYear: 2026 }));
  });

  it("returns 404 when the shift is missing or unpublished", async () => {
    mockSignUpMemberForShift.mockRejectedValue(new NotFoundError("Shift"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(404);
  });

  it("returns 403 for an inactive member", async () => {
    // Historically 403, not 400 — an inactive member is a permission failure, not a
    // malformed request. External callers distinguish these.
    mockSignUpMemberForShift.mockRejectedValue(new ForbiddenError("Only active members can sign up for shifts"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(403);
  });

  it("returns 409 for a duplicate signup", async () => {
    mockSignUpMemberForShift.mockRejectedValue(new ConflictError("Already signed up for this shift"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(409);
  });

  it("returns 409 when the shift is full", async () => {
    mockSignUpMemberForShift.mockRejectedValue(new ConflictError("This shift is full"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(409);
  });

  it("returns 400 when the shift has already started", async () => {
    mockSignUpMemberForShift.mockRejectedValue(new ValidationError("This shift has already started"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when the shift is outside the member's attendance dates", async () => {
    mockSignUpMemberForShift.mockRejectedValue(
      new ValidationError("This shift is outside the member's attendance dates"),
    );

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(400);
  });

  it("returns 422 when there is no active camp year", async () => {
    // Distinct from the other ValidationErrors, which are 400.
    mockSignUpMemberForShift.mockRejectedValue(new ValidationError("No active camp year"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(422);
  });

  it("returns 500 for an unexpected error", async () => {
    mockSignUpMemberForShift.mockRejectedValue(new Error("boom"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(500);
  });
});

describe("DELETE /api/member/shifts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMemberAuth();
    mockDeleteWhere.mockResolvedValue([]);
  });

  it("refuses to cancel another member's signup", async () => {
    mockSignupFindFirst.mockResolvedValue({ id: "signup-1", userId: "other-member" });

    const res = await DELETE(makeRequest("DELETE", "/api/member/shifts?signupId=signup-1"));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Signup not found" });
    expect(mockDeleteWhere).not.toHaveBeenCalled();
  });

  it("cancels the authenticated member's signup", async () => {
    mockSignupFindFirst.mockResolvedValue({ id: "signup-1", userId: "member-1" });

    const res = await DELETE(makeRequest("DELETE", "/api/member/shifts?signupId=signup-1"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
  });
});
