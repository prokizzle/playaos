import { NextRequest } from "next/server";

import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: (...args: unknown[]) => mockSelectCall(...args),
  },
}));

const currentYear = new Date().getFullYear();

// admin_teams lookup resolves the org's active camp year via getActiveCampYear — mocked
// directly rather than through dbAdmin.query.campYears (not part of the select-chain mock).
const mockGetActiveCampYear = vi.fn(async () => currentYear);
vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: (...args: unknown[]) => mockGetActiveCampYear(...args),
}));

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
  adminTeams?: unknown[];
}) {
  mockSelectCall.mockImplementation((selection?: Record<string, unknown>) => {
    if (selection && Object.hasOwn(selection, "count")) {
      return buildSelectChain(opts.count);
    }
    if (selection && "userId" in selection && "attendanceResponse" in selection) {
      return buildSelectChain(opts.campYears ?? []);
    }
    if (selection && "userId" in selection && "name" in selection && !("id" in selection)) {
      return buildSelectChain(opts.adminTeams ?? []);
    }
    return buildSelectChain(opts.profiles);
  });
}

describe("GET /api/member/directory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    whereCalls.length = 0;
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
      campYears: [{ userId: "u1", year: currentYear, attendanceResponse: "attending" }],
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
      campYears: [{ userId: "u1", year: currentYear, attendanceResponse: "attending" }],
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
      campYears: [{ userId: "u2", year: currentYear, attendanceResponse: "not_attending" }],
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
        { userId: "u8", year: 2023, attendanceResponse: "attending" },
        { userId: "u8", year: 2021, attendanceResponse: "attending" },
        { userId: "u8", year: 2022, attendanceResponse: "attending" },
      ],
    });

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.members[0].yearsAttended).toEqual([2021, 2022, 2023]);
  });
});
