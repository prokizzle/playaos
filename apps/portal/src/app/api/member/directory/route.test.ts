import { NextRequest } from "next/server";

import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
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

// We mock dbAdmin.select to be a function that returns a chainable builder
// and resolves to the data we configure per call.
const mockSelectCall = vi.fn();
const whereCalls: SQL[] = [];
const joinCalls: SQL[] = [];

const h = vi.hoisted(() => ({
  requestHeaders: new Map<string, string>(),
  getActiveYear: vi.fn(),
  resolveEventScope: vi.fn(),
  resolveEventContextSelection: vi.fn(),
  loadEventComparisonYear: vi.fn(),
}));

// The real event-scope resolution (apps/portal/src/lib/request-event-scope.ts) runs over these:
// the header portal middleware forwards, the event lookup, and the configured-year rule.
vi.mock("next/headers", () => ({ headers: async () => new Headers([...h.requestHeaders]) }));
vi.mock("@playa-os/portal-auth", () => ({
  resolveEventContextSelection: (...args: unknown[]) => h.resolveEventContextSelection(...args),
  resolveEventContextAccess: vi.fn(),
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: (...args: unknown[]) => h.resolveEventScope(...args),
}));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventComparisonYear: (...args: unknown[]) => h.loadEventComparisonYear(...args),
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (...args: unknown[]) => h.getActiveYear(...args),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: (...args: unknown[]) => mockSelectCall(...args),
  },
}));

const ACTIVE_YEAR = 2026;
const EVENT_A = { id: "event-a", name: "Burn A", slug: "burn-a", startDate: "2026-08-24", endDate: "2026-09-01" };
const EVENT_B = { id: "event-b", name: "Burn B", slug: "burn-b", startDate: "2026-05-01", endDate: "2026-05-04" };
const published = (event: typeof EVENT_A) => ({ ...event, status: "published", timezone: "America/Los_Angeles" });

function setDefaultScope() {
  h.requestHeaders.clear();
  h.getActiveYear.mockResolvedValue({ year: ACTIVE_YEAR, orgId: "org-1", status: "active" });
  // A configured year with no event: the annual path.
  h.resolveEventScope.mockResolvedValue({ status: "annual", year: ACTIVE_YEAR });
  h.resolveEventContextSelection.mockResolvedValue(null);
  h.loadEventComparisonYear.mockResolvedValue(ACTIVE_YEAR);
}

/** Select `eventId` the way portal middleware does for `?eventId=`, Bearer requests included. */
function selectEvent(event: ReturnType<typeof published> | null, eventId = event?.id ?? "event-x") {
  h.requestHeaders.set("x-playaos-event-id", eventId);
  h.resolveEventContextSelection.mockImplementation(async (_actor: unknown, selection: { eventId: string }) =>
    event && selection.eventId === event.id ? event : null,
  );
}

const compile = (conditions: SQL[]) => conditions.map((condition) => new PgDialect().sqlToQuery(condition));
/** The attendance joins: every innerJoin except getAdminTeamNamesByProfile's own admin_teams join. */
const attendanceJoins = () => compile(joinCalls).filter(({ sql }) => !sql.includes('"admin_teams"'));

import { getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";

// Compile the route during collection with hoisted mocks, outside the first request's test timeout.
import { GET } from "./route";

function makeRequest(params: Record<string, string> = {}) {
  const url = new URL("http://localhost/api/member/directory");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new NextRequest(url, { headers: { authorization: "Bearer test-jwt" } });
}

function mockAuth(userId = "u1") {
  (getAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    user: {
      id: userId,
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Test Member",
      clerkUserId: "clerk-1",
    },
    error: null,
  });
}

/**
 * Build a fluent chain that eventually resolves to `data`.
 * Supports: .from().where().orderBy().limit().offset() and .from().where()
 */
function buildSelectChain(data: unknown): unknown {
  const chain: Record<string, unknown> = {};
  const _resolve = () => Promise.resolve(data);
  // Make the chain thenable at any point and chainable through all typical Drizzle methods
  for (const method of ["from", "where", "orderBy", "limit", "offset", "groupBy", "innerJoin", "$dynamic"]) {
    chain[method] = vi.fn((...args: unknown[]) => {
      if (method === "where") whereCalls.push(args[0] as SQL);
      if (method === "innerJoin") joinCalls.push(args[1] as SQL);
      return chain;
    });
  }
  // biome-ignore lint/suspicious/noThenProperty: Drizzle query builder is thenable
  chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve(data).then(resolve, reject);
  return chain;
}

/**
 * Wires dbAdmin.select by result shape so Promise.all / extra team lookups stay
 * order-independent (PLA-1201). Call-index queues flake when select order shifts.
 */
function mockSelectSequence(opts: {
  profiles: unknown[];
  count: Array<{ count: number }>;
  campYears?: unknown[];
  attending?: Array<{ id: string }>;
  adminTeams?: unknown[];
}) {
  mockSelectCall.mockImplementation((selection?: Record<string, unknown>) => {
    if (selection && Object.hasOwn(selection, "count")) {
      return buildSelectChain(opts.count);
    }
    if (selection && "userId" in selection && "year" in selection) {
      return buildSelectChain(opts.campYears ?? []);
    }
    // The attending lookup selects only the profile id.
    if (selection && Object.keys(selection).length === 1 && "id" in selection) {
      return buildSelectChain(opts.attending ?? []);
    }
    if (selection && "userId" in selection && "name" in selection && !("id" in selection)) {
      return buildSelectChain(opts.adminTeams ?? []);
    }
    return buildSelectChain(opts.profiles);
  });
}

const ALICE = {
  id: "u1",
  name: "Alice Smith",
  profilePhotoPath: null,
  yearJoined: 2023,
  role: "member",
  bio: null,
  is747Alumni: false,
};

describe("GET /api/member/directory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    whereCalls.length = 0;
    joinCalls.length = 0;
    setDefaultScope();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns members with attendance data", async () => {
    mockAuth("u1");
    mockSelectSequence({
      profiles: [
        {
          id: "u1",
          name: "Alice Smith",
          profilePhotoPath: null,
          yearJoined: 2023,
          role: "member",
          bio: null,
          is747Alumni: false,
        },
      ],
      count: [{ count: 1 }],
      campYears: [{ userId: "u1", year: ACTIVE_YEAR }],
      attending: [{ id: "u1" }],
    });

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members).toHaveLength(1);
    expect(body.members[0].isAttendingThisYear).toBe(true);
  });

  it("filters to only attending members when filter=attending", async () => {
    mockAuth("u1");
    mockSelectSequence({
      profiles: [
        {
          id: "u1",
          name: "Alice Smith",
          profilePhotoPath: null,
          yearJoined: 2023,
          role: "member",
          bio: null,
          is747Alumni: false,
        },
      ],
      count: [{ count: 1 }],
      campYears: [{ userId: "u1", year: ACTIVE_YEAR }],
      attending: [{ id: "u1" }],
    });

    const res = await GET(makeRequest({ filter: "attending" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].isAttendingThisYear).toBe(true);
  });

  it("marks non-attending members correctly", async () => {
    mockAuth("u2");
    mockSelectSequence({
      profiles: [
        {
          id: "u2",
          name: "Bob Jones",
          profilePhotoPath: null,
          yearJoined: 2024,
          role: "member",
          bio: null,
          is747Alumni: false,
        },
      ],
      count: [{ count: 1 }],
      campYears: [{ userId: "u2", year: ACTIVE_YEAR }],
      attending: [],
    });

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.members[0].isAttendingThisYear).toBe(false);
  });

  it("returns 401 when not authenticated", async () => {
    (getAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: null,
      error: "Unauthorized",
    });

    const res = await GET(makeRequest());

    expect(res.status).toBe(401);
  });

  it("abbreviates non-admin member names", async () => {
    mockAuth("u3");
    mockSelectSequence({
      profiles: [
        {
          id: "u3",
          name: "Charlie Brown",
          profilePhotoPath: null,
          yearJoined: 2023,
          role: "member",
          bio: null,
          is747Alumni: false,
        },
      ],
      count: [{ count: 1 }],
    });

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.members[0].name).toBe("Charlie B.");
  });

  it("shows full name and computed team label for admin members", async () => {
    mockAuth("u4");
    mockSelectSequence({
      profiles: [
        {
          id: "u4",
          name: "Diana Prince",
          profilePhotoPath: null,
          yearJoined: 2022,
          role: "admin",
          bio: null,
          is747Alumni: false,
        },
      ],
      count: [{ count: 1 }],
      adminTeams: [{ userId: "u4", name: "Kitchen Lead" }],
    });

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.members[0].name).toBe("Diana Prince");
    expect(body.members[0].adminTitle).toBe("Kitchen Lead");
  });

  it("returns null adminTitle for an admin with no team assignment", async () => {
    mockAuth("u12");
    mockSelectSequence({
      profiles: [
        {
          id: "u12",
          name: "Grace Hopper",
          profilePhotoPath: null,
          yearJoined: 2021,
          role: "admin",
          bio: null,
          is747Alumni: false,
        },
      ],
      count: [{ count: 1 }],
    });

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.members[0].adminTitle).toBeNull();
  });

  it("filters by search query when q param is provided", async () => {
    mockAuth("u5");
    mockSelectSequence({
      profiles: [
        {
          id: "u5",
          name: "Eve Adams",
          profilePhotoPath: null,
          yearJoined: 2023,
          role: "member",
          bio: null,
          is747Alumni: false,
        },
      ],
      count: [{ count: 1 }],
    });

    const res = await GET(makeRequest({ q: "Eve" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].name).toBe("Eve A.");
    const predicates = whereCalls
      .map((where) => new PgDialect().sqlToQuery(where))
      .filter(({ sql }) => sql.includes("word_similarity"));
    expect(predicates).toHaveLength(2);
    expect(predicates[0]).toEqual(predicates[1]);
    expect(predicates[0].sql).toContain('"profiles"."org_id"');
    expect(predicates[0].sql).not.toContain('"profiles"."email"');
    expect(predicates[0].params).toContain("Eve");
    expect(predicates[0].params.filter((value) => value === "Eve")).toHaveLength(2);
  });

  it("omits whitespace-only search without widening the directory projection", async () => {
    mockAuth();
    mockSelectSequence({ profiles: [], count: [{ count: 0 }] });
    expect((await GET(makeRequest({ q: "   " }))).status).toBe(200);
    for (const where of whereCalls) {
      const query = new PgDialect().sqlToQuery(where);
      expect(query.sql).not.toContain("word_similarity");
      expect(query.sql).not.toContain('"profiles"."email"');
    }
  });

  it("binds literal search metacharacters for both list and count", async () => {
    mockAuth();
    mockSelectSequence({ profiles: [], count: [{ count: 0 }] });
    expect((await GET(makeRequest({ q: "  José%_  " }))).status).toBe(200);
    const searches = whereCalls
      .map((where) => new PgDialect().sqlToQuery(where))
      .filter(({ sql }) => sql.includes("word_similarity"));
    expect(searches).toHaveLength(2);
    expect(searches[0]).toEqual(searches[1]);
    expect(searches[0].params).toContain("José%_");
    expect(searches[0].params.filter((value) => value === "José%_")).toHaveLength(2);
    expect(searches[0].sql).not.toContain("José");
  });

  it("handles filter=attending with no attending members (empty join result)", async () => {
    mockAuth("u6");
    // When filter=attending, the route inner-joins member_camp_years server-side.
    // With no one attending, the joined profiles query yields no rows, so the
    // member list is naturally empty (no client-side short-circuit needed).
    mockSelectSequence({ profiles: [], count: [{ count: 0 }] });

    const res = await GET(makeRequest({ filter: "attending" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members).toEqual([]);
    expect(body.total).toBe(0);
    expect(body.limit).toBeDefined();
    expect(body.offset).toBeDefined();
  });

  it("handles empty count result gracefully (total defaults to 0)", async () => {
    mockAuth("u11");
    mockSelectCall.mockImplementation((selection?: Record<string, unknown>) => {
      if (selection && Object.hasOwn(selection, "count")) {
        return buildSelectChain([]);
      }
      return buildSelectChain([]);
    });

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.total).toBe(0);
  });

  it("returns 500 when database throws an error", async () => {
    mockAuth("u7");

    mockSelectCall.mockImplementation(() => {
      throw new Error("DB connection failed");
    });

    const res = await GET(makeRequest());

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch directory");
  });

  it("returns 401 with fallback message when user is null and error is null", async () => {
    (getAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: null,
      error: null,
    });

    const res = await GET(makeRequest());

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("uses Unknown for member with empty name", async () => {
    mockAuth("u9");
    mockSelectSequence({
      profiles: [
        { id: "u9", name: "", profilePhotoPath: null, yearJoined: 2023, role: "member", bio: null, is747Alumni: false },
      ],
      count: [{ count: 1 }],
    });

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].name).toBe("Unknown");
  });

  it("abbreviates single-word member name without a last initial", async () => {
    mockAuth("u10");
    mockSelectSequence({
      profiles: [
        {
          id: "u10",
          name: "Cher",
          profilePhotoPath: null,
          yearJoined: 2023,
          role: "member",
          bio: null,
          is747Alumni: false,
        },
      ],
      count: [{ count: 1 }],
    });

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].name).toBe("Cher");
  });

  it("sorts yearsAttended ascending when member has multiple camp years", async () => {
    mockAuth("u8");
    mockSelectSequence({
      profiles: [
        {
          id: "u8",
          name: "Frank Zappa",
          profilePhotoPath: null,
          yearJoined: 2020,
          role: "member",
          bio: null,
          is747Alumni: false,
        },
      ],
      count: [{ count: 1 }],
      // Multiple camp year entries out of order
      campYears: [
        { userId: "u8", year: 2023 },
        { userId: "u8", year: 2021 },
        { userId: "u8", year: 2022 },
      ],
    });

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].yearsAttended).toEqual([2021, 2022, 2023]);
  });

  it("scopes annual attendance to the configured camp year, never the server clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-03-01T12:00:00Z"));
    mockAuth("u1");
    mockSelectSequence({ profiles: [ALICE], count: [{ count: 1 }], attending: [{ id: "u1" }] });

    const res = await GET(makeRequest({ filter: "attending" }));

    expect(res.status).toBe(200);
    expect((await res.json()).members[0].isAttendingThisYear).toBe(true);
    const joins = attendanceJoins();
    expect(joins.length).toBeGreaterThan(0);
    for (const join of joins) {
      expect(join.sql).toContain('"member_camp_years"."year"');
      expect(join.params).toContain(ACTIVE_YEAR);
      expect(join.params).not.toContain(2031);
    }
  });

  it("reads attendance from the selected event's participations, not a same-year event's", async () => {
    mockAuth("u1");
    selectEvent(published(EVENT_A));
    // The event's camp year (its legacy year here) keys admin teams, not the configured year.
    h.loadEventComparisonYear.mockResolvedValue(2025);
    mockSelectSequence({ profiles: [ALICE], count: [{ count: 1 }], attending: [{ id: "u1" }] });

    const res = await GET(makeRequest({ eventId: "event-a", filter: "attending" }));

    expect(res.status).toBe(200);
    expect((await res.json()).members[0].isAttendingThisYear).toBe(true);
    const joins = attendanceJoins();
    // The filtered list, its count, and the attending lookup all join the event's participations.
    expect(joins).toHaveLength(3);
    for (const join of joins) {
      expect(join.sql).toContain('"event_participations"."event_id"');
      expect(join.sql).toContain('"event_participations"."status"');
      expect(join.sql).not.toContain("member_camp_years");
      expect(join.params).toEqual(expect.arrayContaining(["event-a", "confirmed", "attending"]));
      expect(join.params).not.toContain("event-b");
    }
    const teams = compile(whereCalls).find(({ sql }) => sql.includes('"admin_teams"'));
    // The event's teams (and legacy teams of its provenance year), never the configured year's.
    expect(teams?.sql).toContain('"admin_teams"."event_id" = $');
    expect(teams?.params).toContain("event-a");
    expect(teams?.params).not.toContain("event-b");
    expect(teams?.params).not.toContain(ACTIVE_YEAR);
  });

  it("reads each of two same-year events' admin teams, never the other's (playa-0i3qp.11.2.66)", async () => {
    mockAuth("u1");
    const admin = { ...ALICE, role: "admin" };
    const teamsFor = async (event: ReturnType<typeof published>) => {
      whereCalls.length = 0;
      selectEvent(event);
      h.loadEventComparisonYear.mockResolvedValue(ACTIVE_YEAR);
      mockSelectSequence({
        profiles: [admin],
        count: [{ count: 1 }],
        attending: [{ id: "u1" }],
        adminTeams: [{ userId: "u1", name: `${event.name} Leads` }],
      });
      const res = await GET(makeRequest({ eventId: event.id }));
      expect(res.status).toBe(200);
      const where = compile(whereCalls).find(({ sql }) => sql.includes('"admin_teams"'));
      return { where, title: (await res.json()).members[0].adminTitle };
    };

    // EVENT_A and EVENT_B both start in 2026.
    const a = await teamsFor(published(EVENT_A));
    const b = await teamsFor(published(EVENT_B));

    expect(a.where?.params).toContain("event-a");
    expect(a.where?.params).not.toContain("event-b");
    expect(b.where?.params).toContain("event-b");
    expect(b.where?.params).not.toContain("event-a");
    // A team is never matched by the shared year alone: a year-keyed team needs the event's provenance.
    for (const { where } of [a, b]) {
      expect(where?.sql).not.toMatch(/"admin_teams"\."year" = \$/);
      expect(where?.sql).toContain("legacy_camp_year_details");
    }
    expect(a.title).toBe("Burn A Leads");
    expect(b.title).toBe("Burn B Leads");
  });

  it("returns 409 with the candidates when the configured year has several events", async () => {
    mockAuth("u1");
    h.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: ACTIVE_YEAR,
      candidates: [EVENT_A, EVENT_B],
    });
    h.resolveEventContextSelection.mockImplementation(async (_actor: unknown, selection: { eventId: string }) =>
      selection.eventId === "event-a" ? published(EVENT_A) : published(EVENT_B),
    );

    const res = await GET(makeRequest());

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("EVENT_REQUIRED");
    expect(body.details.candidates.map((c: { id: string }) => c.id)).toEqual(["event-a", "event-b"]);
    expect(mockSelectCall).not.toHaveBeenCalled();
  });

  it("returns 404 for a foreign or unknown eventId", async () => {
    mockAuth("u1");
    selectEvent(null, "foreign-event");

    const res = await GET(makeRequest({ eventId: "foreign-event" }));

    expect(res.status).toBe(404);
    expect(mockSelectCall).not.toHaveBeenCalled();
  });

  it("still lists members, with nobody attending, when no camp year is configured", async () => {
    mockAuth("u1");
    h.getActiveYear.mockResolvedValue(null);
    mockSelectSequence({ profiles: [ALICE], count: [{ count: 1 }], attending: [{ id: "u1" }] });

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].isAttendingThisYear).toBe(false);
    expect(attendanceJoins()).toHaveLength(0);

    const filtered = await GET(makeRequest({ filter: "attending" }));
    expect(await filtered.json()).toEqual({ members: [], total: 0, limit: 50, offset: 0 });
  });
});
