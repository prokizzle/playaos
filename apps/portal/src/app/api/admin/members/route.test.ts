import type { NextRequest } from "next/server";

import { encodeMemberCursor } from "@playa-os/portal-data/members/list-cursor";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockRequireAdminContext = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    orgId: "org-1",
    userId: "admin-1",
    profileId: "admin-1",
    role: "admin",
    email: "admin@example.com",
  }),
);
const {
  mockQueryProfilesFindMany,
  mockQueryProfilesFindFirst,
  mockQueryMemberCampYearsFindMany,
  mockSelectFrom,
  mockInsert,
  mockGetRequestEventScope,
  mockResolveRenderedEventScope,
} = vi.hoisted(() => ({
  mockGetRequestEventScope: vi.fn(),
  mockResolveRenderedEventScope: vi.fn(),
  mockQueryProfilesFindMany: vi.fn(),
  mockQueryProfilesFindFirst: vi.fn(),
  mockQueryMemberCampYearsFindMany: vi.fn(),
  mockSelectFrom: vi.fn(),
  mockInsert: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/api/auth", () => ({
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

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  // Stand-in for the real tier gate: a delegate (non-admin role) is refused with ForbiddenError.
  requireFullAdminContext: async () => {
    const ctx = await mockRequireAdminContext();
    if (ctx.role !== "admin" && ctx.role !== "super_admin") {
      const { ForbiddenError } = await import("@playa-os/portal-infra/errors/errors");
      throw new ForbiddenError();
    }
    return ctx;
  },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// PLA-390: gate added to POST. Default to no-op so existing happy-path
// tests pass; per-test overrides simulate the at-cap rejection.
vi.mock("@playa-os/portal-data/gates/plan-limits", () => ({
  checkPlanLimit: vi.fn().mockResolvedValue(undefined),
  // Pure predicate — preserve real behavior so callers' branch logic is testable.
  statusCountsAgainstMemberCap: (s: string) => s === "approved" || s === "active",
  statusCountsAgainstAdminCap: (s: string) => s === "approved" || s === "active",
  // Runs the callback with a tx stand-in that reuses mockInsert, so existing
  // insert-shape assertions keep working under the transaction wrapper.
  runWithOrgLock: (_orgId: string, fn: (tx: unknown) => Promise<unknown>) => fn({ insert: mockInsert }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: {
        findMany: (...args: unknown[]) => mockQueryProfilesFindMany(...args),
        findFirst: (...args: unknown[]) => mockQueryProfilesFindFirst(...args),
      },
      memberCampYears: {
        findMany: (...args: unknown[]) => mockQueryMemberCampYearsFindMany(...args),
      },
    },
    select: (...args: unknown[]) => mockSelectFrom(...args),
    insert: (...args: unknown[]) => mockInsert(...args),
  },
}));

vi.mock("@/lib/request-event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/request-event-scope")>()),
  getRequestEventScope: (...args: unknown[]) => mockGetRequestEventScope(...args),
  resolveRenderedEventScope: (...args: unknown[]) => mockResolveRenderedEventScope(...args),
}));

const { AuthError, ForbiddenError } = await import("@playa-os/portal-infra/errors/errors");
const { GET, POST } = await import("./route");

function makeGetRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/admin/members");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new Request(url.toString(), {
    method: "GET",
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/admin/members", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAdminAuth() {
  mockRequireAdminContext.mockResolvedValue({
    orgId: "org-1",
    userId: "admin-1",
    profileId: "admin-1",
    role: "admin",
    email: "admin@example.com",
  });
}

// Shelter rows for dbAdmin.select().from(shelterAssignments).innerJoin(shelters).where(...)
let shelterSelectRows: { userId: string; status: string }[] = [];

function mockCountQuery(count: number) {
  mockSelectFrom.mockImplementation(() => {
    // Return a chainable object that supports both .from().where() and .from().innerJoin().where()
    const whereMock = vi.fn().mockResolvedValue([{ count }]);
    const innerJoinMock = vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(shelterSelectRows) });
    const fromMock = vi.fn().mockReturnValue({ where: whereMock, innerJoin: innerJoinMock });
    return { from: fromMock };
  });
}

function mockShelterSelectQuery(rows: { userId: string; status: string }[]) {
  shelterSelectRows = rows;
}

// =============================================================================
// GET /api/admin/members
// =============================================================================

describe("GET /api/admin/members", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAdminAuth();
    mockGetRequestEventScope.mockResolvedValue({ kind: "annual", year: 2031 });
    // Default: no camp year or shelter data for any member
    mockQueryMemberCampYearsFindMany.mockResolvedValue([]);
    mockShelterSelectQuery([]);
  });

  it("returns 401 if not authenticated", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new AuthError("Missing or invalid session"));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns 403 if not admin", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError("Admin access required"));

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(403);
  });

  it("returns paginated member list", async () => {
    mockAdminAuth();
    const members = [
      {
        id: "user-1",
        name: "Test User",
        firstName: "Test",
        lastName: "User",
        email: "test@example.com",
        phone: null,
        role: "member",
        status: "active",
        adminRoles: null,
        invitedAt: null,
        createdAt: "2026-01-01",
      },
    ];
    mockQueryProfilesFindMany.mockResolvedValue(members);
    mockCountQuery(1);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(1);
    expect(body.members[0].firstName).toBe("Test");
    expect(body.total).toBe(1);
  });

  it("supports search by name/email", async () => {
    mockAdminAuth();
    const members = [
      {
        id: "user-1",
        name: "Jane Smith",
        firstName: "Jane",
        lastName: "Smith",
        email: "jane@example.com",
        phone: null,
        role: "member",
        status: "active",
        adminRoles: null,
        invitedAt: null,
        createdAt: "2026-01-01",
      },
    ];
    mockQueryProfilesFindMany.mockResolvedValue(members);
    mockCountQuery(1);

    const res = await GET(makeGetRequest({ q: "jane" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(1);
    expect(body.members[0].name).toBe("Jane Smith");
  });

  it("returns 500 and calls logError when query fails", async () => {
    mockAdminAuth();
    mockQueryProfilesFindMany.mockRejectedValue(new Error("relation does not exist"));
    mockCountQuery(0);

    const { logError } = await import("@playa-os/portal-infra/errors/logger");
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch members");
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "GET /api/admin/members" });
  });

  it("supports role and status filters", async () => {
    mockAdminAuth();
    mockQueryProfilesFindMany.mockResolvedValue([]);
    mockCountQuery(0);

    const res = await GET(makeGetRequest({ role: "admin", status: "active" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(0);
    expect(body.total).toBe(0);
  });

  it("rejects invalid role filters", async () => {
    mockAdminAuth();

    const res = await GET(makeGetRequest({ role: "applicant" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Invalid role filter");
  });

  it("rejects invalid status filters", async () => {
    mockAdminAuth();

    const res = await GET(makeGetRequest({ status: "registered" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Invalid status filter");
  });

  it("returns 401 with 'Unauthorized' when user is null and error is also null", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new AuthError("Unauthorized"));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 403 when user role is null/undefined", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError("Permission denied"));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(403);
  });

  it("skips role filter when role is 'all'", async () => {
    mockAdminAuth();
    mockQueryProfilesFindMany.mockResolvedValue([]);
    mockCountQuery(0);

    const res = await GET(makeGetRequest({ role: "all" }));
    expect(res.status).toBe(200);
  });

  it("skips status filter when status is 'all'", async () => {
    mockAdminAuth();
    mockQueryProfilesFindMany.mockResolvedValue([]);
    mockCountQuery(0);

    const res = await GET(makeGetRequest({ status: "all" }));
    expect(res.status).toBe(200);
  });

  it("filters by attending=true with matching user ids", async () => {
    mockAdminAuth();
    mockQueryMemberCampYearsFindMany.mockResolvedValue([{ userId: "user-1" }, { userId: "user-2" }]);
    mockQueryProfilesFindMany.mockResolvedValue([
      {
        id: "user-1",
        name: "Attending User",
        firstName: "Attending",
        lastName: "User",
        email: "attend@example.com",
        phone: null,
        role: "member",
        status: "active",
        adminRoles: null,
        invitedAt: null,
        createdAt: "2026-01-01",
      },
    ]);
    mockCountQuery(1);

    const res = await GET(makeGetRequest({ attending: "true" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members[0].isAttendingThisYear).toBe(true);
  });

  it("filters by attending=true with empty attendingUserIds", async () => {
    mockAdminAuth();
    mockQueryMemberCampYearsFindMany.mockResolvedValue([]);
    mockQueryProfilesFindMany.mockResolvedValue([]);
    mockCountQuery(0);

    const res = await GET(makeGetRequest({ attending: "true" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(0);
  });

  it("filters by attending=false excluding attending users", async () => {
    mockAdminAuth();
    mockQueryMemberCampYearsFindMany.mockResolvedValue([{ userId: "user-1" }]);
    mockQueryProfilesFindMany.mockResolvedValue([
      {
        id: "user-2",
        name: "Not Attending",
        firstName: "Not",
        lastName: "Attending",
        email: "notattend@example.com",
        phone: null,
        role: "member",
        status: "active",
        adminRoles: null,
        invitedAt: null,
        createdAt: "2026-01-01",
      },
    ]);
    mockCountQuery(1);

    const res = await GET(makeGetRequest({ attending: "false" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    // user-1 is in the attending set so should be excluded
    expect(body.members).toHaveLength(1);
    expect(body.members[0].id).toBe("user-2");
    expect(body.members[0].isAttendingThisYear).toBe(false);
  });

  it("supports sortBy=name with sortOrder=asc", async () => {
    mockAdminAuth();
    mockQueryProfilesFindMany.mockResolvedValue([]);
    mockCountQuery(0);

    const res = await GET(makeGetRequest({ sortBy: "name", sortOrder: "asc" }));
    expect(res.status).toBe(200);
  });

  it("supports sortBy=email with default desc order", async () => {
    mockAdminAuth();
    mockQueryProfilesFindMany.mockResolvedValue([]);
    mockCountQuery(0);

    const res = await GET(makeGetRequest({ sortBy: "email" }));
    expect(res.status).toBe(200);
  });

  it("uses default sortBy=created_at for invalid sortBy param", async () => {
    mockAdminAuth();
    mockQueryProfilesFindMany.mockResolvedValue([]);
    mockCountQuery(0);

    const res = await GET(makeGetRequest({ sortBy: "invalid_column" }));
    expect(res.status).toBe(200);
  });

  it("clamps limit to 100 when higher value provided", async () => {
    mockAdminAuth();
    mockQueryProfilesFindMany.mockResolvedValue([]);
    mockCountQuery(0);

    const res = await GET(makeGetRequest({ limit: "200" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.limit).toBe(100);
  });

  it("supports custom offset", async () => {
    mockAdminAuth();
    mockQueryProfilesFindMany.mockResolvedValue([]);
    mockCountQuery(0);

    const res = await GET(makeGetRequest({ offset: "10" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.offset).toBe(10);
  });

  it("returns isAttendingThisYear as null when no attending filter", async () => {
    mockAdminAuth();
    mockQueryProfilesFindMany.mockResolvedValue([
      {
        id: "user-1",
        name: "User",
        firstName: "User",
        lastName: "One",
        email: "user@example.com",
        phone: null,
        role: "member",
        status: "active",
        adminRoles: null,
        invitedAt: null,
        createdAt: "2026-01-01",
      },
    ]);
    mockCountQuery(1);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members[0].isAttendingThisYear).toBeNull();
  });

  it("returns super_admin as authorized", async () => {
    mockRequireAdminContext.mockResolvedValueOnce({
      orgId: "org-1",
      userId: "sa-1",
      profileId: "sa-1",
      role: "super_admin",
      email: "sa@example.com",
    });
    mockQueryProfilesFindMany.mockResolvedValue([]);
    mockCountQuery(0);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
  });

  it("returns total as 0 when countResult is empty", async () => {
    mockAdminAuth();
    mockQueryProfilesFindMany.mockResolvedValue([]);
    mockSelectFrom.mockImplementation(() => {
      const whereMock = vi.fn().mockResolvedValue([]);
      const innerJoinMock = vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([]) });
      const fromMock = vi.fn().mockReturnValue({ where: whereMock, innerJoin: innerJoinMock });
      return { from: fromMock };
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(0);
  });

  it("returns attendanceResponse from camp year data", async () => {
    mockAdminAuth();
    const members = [
      {
        id: "user-1",
        name: "Test User",
        firstName: "Test",
        lastName: "User",
        email: "test@example.com",
        phone: null,
        role: "member",
        status: "active",
        adminRoles: null,
        invitedAt: null,
        createdAt: "2026-01-01",
      },
    ];
    mockQueryProfilesFindMany.mockResolvedValue(members);
    mockCountQuery(1);
    mockQueryMemberCampYearsFindMany.mockResolvedValue([
      { userId: "user-1", attendanceResponse: "attending", shelterWizardDone: false },
    ]);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members[0].attendanceResponse).toBe("attending");
  });

  it("returns shelterStatus as set_up for a confirmed shelter assignment", async () => {
    mockAdminAuth();
    const members = [
      {
        id: "user-1",
        name: "Test User",
        firstName: "Test",
        lastName: "User",
        email: "test@example.com",
        phone: null,
        role: "member",
        status: "active",
        adminRoles: null,
        invitedAt: null,
        createdAt: "2026-01-01",
      },
    ];
    mockQueryProfilesFindMany.mockResolvedValue(members);
    mockCountQuery(1);
    mockQueryMemberCampYearsFindMany.mockResolvedValue([
      { userId: "user-1", attendanceResponse: "attending", shelterWizardDone: false },
    ]);
    mockShelterSelectQuery([{ userId: "user-1", status: "confirmed" }]);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members[0].shelterStatus).toBe("set_up");
  });
});

describe("GET /api/admin/members event scope (playa-0i3qp.11.2.20, ADR-132)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAdminAuth();
    mockGetRequestEventScope.mockResolvedValue({ kind: "annual", year: 2031 });
    mockQueryMemberCampYearsFindMany.mockResolvedValue([]);
    mockQueryProfilesFindMany.mockResolvedValue([]);
    mockShelterSelectQuery([]);
    mockCountQuery(0);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("resolves the scope for a delegated admin as an organizer of their org", async () => {
    mockRequireAdminContext.mockResolvedValue({
      orgId: "org-1",
      userId: "delegate-1",
      profileId: "delegate-1",
      role: "member",
      email: "delegate@example.com",
    });

    await GET(makeGetRequest());

    expect(mockGetRequestEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "delegate-1", role: "admin" },
      "manage",
    );
  });

  it("resolves the scope as the calling admin", async () => {
    await GET(makeGetRequest());

    expect(mockGetRequestEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "admin-1", role: "admin" },
      "manage",
    );
  });

  it("reads the configured camp year's attendance on the annual path, not the clock year's", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2040-06-01T12:00:00Z"));

    expect((await GET(makeGetRequest({ attending: "true" }))).status).toBe(200);

    const { params } = new PgDialect().sqlToQuery(mockQueryMemberCampYearsFindMany.mock.calls[0][0].where);
    expect(params).toContain(2031);
    expect(params).not.toContain(2040);
  });

  it("limits an event's list to its participants", async () => {
    mockGetRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2031 });

    expect((await GET(makeGetRequest({ eventId: "event-a" }))).status).toBe(200);

    const { sql, params } = new PgDialect().sqlToQuery(mockQueryProfilesFindMany.mock.calls[0][0].where);
    expect(sql).toContain('exists (select 1 from "event_participations"');
    expect(params).toContain("event-a");
    expect(mockQueryMemberCampYearsFindMany).not.toHaveBeenCalled();
  });

  describe("cursor keyset (PLA-347)", () => {
    const cursor = { createdAt: "2026-03-01T12:00:00.000Z", id: "member-9" };
    /** The rendered WHERE with every `$n` placeholder replaced by `?`, so the keyset reads as text. */
    const renderedWhere = () => {
      const { sql, params } = new PgDialect().sqlToQuery(mockQueryProfilesFindMany.mock.calls[0][0].where);
      return { sql: sql.replace(/\$\d+/g, "?"), params };
    };

    it.each([
      ["desc", "<"],
      ["asc", ">"],
    ] as const)("pages %s strictly after the cursor's (created_at, id)", async (sortOrder, op) => {
      const res = await GET(makeGetRequest({ cursor: encodeMemberCursor(cursor), sortOrder }));
      expect(res.status).toBe(200);

      const { sql, params } = renderedWhere();
      expect(sql).toContain(
        `("profiles"."created_at" ${op} ? or ("profiles"."created_at" = ? and "profiles"."id" ${op} ?))`,
      );
      expect(params).toEqual(expect.arrayContaining([cursor.createdAt, cursor.id]));
    });

    it("skips the keyset when the client pages by offset", async () => {
      await GET(makeGetRequest({ cursor: encodeMemberCursor(cursor), offset: "50" }));

      const { sql, params } = renderedWhere();
      expect(sql).not.toContain('"profiles"."created_at" < ?');
      expect(params).not.toContain(cursor.id);
    });
  });

  it("returns 409 EVENT_REQUIRED with candidates when the year matches several events", async () => {
    const candidates = [
      { id: "event-a", name: "A", slug: "a", startDate: null, endDate: null },
      { id: "event-b", name: "B", slug: "b", startDate: null, endDate: null },
    ];
    mockGetRequestEventScope.mockResolvedValue({ kind: "event_required", year: 2031, candidates });

    const res = await GET(makeGetRequest());

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2031, candidates } });
    expect(mockQueryProfilesFindMany).not.toHaveBeenCalled();
  });

  it("returns 404 for an eventId the admin cannot use", async () => {
    mockGetRequestEventScope.mockResolvedValue({ kind: "event_not_found" });

    expect((await GET(makeGetRequest({ eventId: "foreign" }))).status).toBe(404);
    expect(mockQueryProfilesFindMany).not.toHaveBeenCalled();
  });

  it("re-authorizes the page's rendered scope token instead of rereading the event cookie (#2352 review)", async () => {
    mockResolveRenderedEventScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2031 });

    expect((await GET(makeGetRequest({ scope: "event-a" }))).status).toBe(200);

    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "admin-1", role: "admin" },
      "event-a",
      "manage",
      { access: "read" },
    );
    expect(mockGetRequestEventScope).not.toHaveBeenCalled();
    const { params } = new PgDialect().sqlToQuery(mockQueryProfilesFindMany.mock.calls[0][0].where);
    expect(params).toContain("event-a");
  });

  it("returns 403 for a stale rendered scope token, listing nothing", async () => {
    mockResolveRenderedEventScope.mockRejectedValue(new ForbiddenError("Event scope is no longer current"));

    const res = await GET(makeGetRequest({ scope: "annual:2030" }));

    expect(res.status).toBe(403);
    expect(mockQueryProfilesFindMany).not.toHaveBeenCalled();
  });
});

// =============================================================================
// POST /api/admin/members
// =============================================================================

describe("POST /api/admin/members", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAdminAuth();
  });

  it("returns 401 if not authenticated", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new AuthError("Missing or invalid session"));
    const res = await POST(makePostRequest({ firstName: "Test", lastName: "User", email: "test@example.com" }));
    expect(res.status).toBe(401);
  });

  it("refuses a scoped delegate (non-admin role) and inserts nothing (PORTAL-04)", async () => {
    mockRequireAdminContext.mockResolvedValue({
      orgId: "org-1",
      userId: "delegate-1",
      profileId: "delegate-1",
      role: "member",
      adminRoles: ["finance"],
      email: "d@example.com",
    });
    const res = await POST(
      makePostRequest({ firstName: "Test", lastName: "User", email: "test@example.com", status: "active" }),
    );
    expect(res.status).toBe(403);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 400 for an unknown status (PORTAL-04)", async () => {
    mockAdminAuth();
    const res = await POST(
      makePostRequest({ firstName: "Test", lastName: "User", email: "test@example.com", status: "bogus" }),
    );
    expect(res.status).toBe(400);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 400 for missing required fields", async () => {
    mockAdminAuth();
    const res = await POST(makePostRequest({ firstName: "Test" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 for invalid role", async () => {
    mockAdminAuth();
    const res = await POST(
      makePostRequest({ firstName: "Test", lastName: "User", email: "test@example.com", role: "invalid" }),
    );
    expect(res.status).toBe(400);
  });

  it("creates user successfully", async () => {
    mockAdminAuth();
    // No existing profile with that email
    mockQueryProfilesFindFirst.mockResolvedValue(null);

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-user-1" }]);
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(
      makePostRequest({
        firstName: "New",
        lastName: "Member",
        email: "new@example.com",
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("new-user-1");
    expect(body.name).toBe("New Member");
  });

  it("creates user with sendInvite flag", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(null);

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-user-1" }]);
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(
      makePostRequest({
        firstName: "New",
        lastName: "Member",
        email: "new@example.com",
        sendInvite: true,
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("new-user-1");
    expect(body.name).toBe("New Member");
  });

  it("creates user without invite", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(null);

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-user-2" }]);
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(
      makePostRequest({
        firstName: "Silent",
        lastName: "Add",
        email: "silent@example.com",
        sendInvite: false,
      }),
    );
    expect(res.status).toBe(201);
  });

  it("returns 409 for duplicate email", async () => {
    mockAdminAuth();
    // Existing profile with that email
    mockQueryProfilesFindFirst.mockResolvedValue({ id: "existing-user" });

    const res = await POST(makePostRequest({ firstName: "Dupe", lastName: "User", email: "dupe@example.com" }));
    expect(res.status).toBe(409);
  });

  it("returns 403 when non-admin tries to create member", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError("Admin access required"));

    const res = await POST(makePostRequest({ firstName: "New", lastName: "User", email: "new@example.com" }));
    expect(res.status).toBe(403);
  });

  it("returns 401 with 'Unauthorized' fallback when user is null and error is null", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new AuthError("Unauthorized"));

    const res = await POST(makePostRequest({ firstName: "Test", lastName: "User", email: "test@example.com" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 403 when user role is null/undefined", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError("Permission denied"));

    const res = await POST(makePostRequest({ firstName: "New", lastName: "User", email: "new@example.com" }));
    expect(res.status).toBe(403);
  });

  it("returns 403 when non-super-admin tries to create an admin profile (PLA-1057 parity)", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(null);

    const res = await POST(
      makePostRequest({
        firstName: "Admin",
        lastName: "User",
        email: "admin-new@example.com",
        role: "admin",
        status: "active",
      }),
    );
    expect(res.status).toBe(403);
    expect(mockInsert).not.toHaveBeenCalled();
    const body = await res.json();
    expect(body.error).toBe("Only super admins can grant an admin role");
  });

  it("allows super_admin to create an admin profile", async () => {
    mockRequireAdminContext.mockResolvedValueOnce({
      orgId: "org-1",
      userId: "sa-1",
      profileId: "sa-1",
      role: "super_admin",
      email: "sa@example.com",
    });
    mockQueryProfilesFindFirst.mockResolvedValue(null);

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-user-3" }]);
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(
      makePostRequest({
        firstName: "Admin",
        lastName: "User",
        email: "admin-new@example.com",
        role: "admin",
        status: "active",
        phone: "555-1234",
      }),
    );
    expect(res.status).toBe(201);
  });

  it("checks the admin cap (not just the member cap) when creating an active admin profile", async () => {
    mockRequireAdminContext.mockResolvedValueOnce({
      orgId: "org-1",
      userId: "sa-1",
      profileId: "sa-1",
      role: "super_admin",
      email: "sa@example.com",
    });
    mockQueryProfilesFindFirst.mockResolvedValue(null);
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(checkPlanLimit).mockClear();

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-user-admin-cap" }]);
    mockInsert.mockReturnValue({ values: vi.fn().mockReturnValue({ returning: returningMock }) });

    const res = await POST(
      makePostRequest({
        firstName: "Admin",
        lastName: "Cap",
        email: "admin-cap@example.com",
        role: "admin",
        status: "active",
      }),
    );

    expect(res.status).toBe(201);
    expect(checkPlanLimit).toHaveBeenCalledWith("org-1", "members", expect.anything());
    expect(checkPlanLimit).toHaveBeenCalledWith("org-1", "admins", expect.anything());
  });

  it("returns 402 and does not insert when the admin cap (not member cap) rejects", async () => {
    mockRequireAdminContext.mockResolvedValueOnce({
      orgId: "org-1",
      userId: "sa-1",
      profileId: "sa-1",
      role: "super_admin",
      email: "sa@example.com",
    });
    mockQueryProfilesFindFirst.mockResolvedValue(null);
    const { PlanLimitError } = await import("@playa-os/portal-infra/errors");
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(checkPlanLimit).mockImplementation(async (_orgId, limitName) => {
      if (limitName === "admins") {
        throw new PlanLimitError({ limitName: "admins", currentCount: 3, maxAllowed: 3, planName: "Free" });
      }
    });

    const res = await POST(
      makePostRequest({
        firstName: "Over",
        lastName: "AdminCap",
        email: "over-admin-cap@example.com",
        role: "admin",
        status: "active",
      }),
    );

    expect(res.status).toBe(402);
    expect(mockInsert).not.toHaveBeenCalled();
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("Free plan allows 3 admin users");
  });

  it("rejects applicant role creation from members API", async () => {
    mockAdminAuth();

    const res = await POST(
      makePostRequest({
        firstName: "App",
        lastName: "User",
        email: "app@example.com",
        role: "applicant",
      }),
    );
    expect(res.status).toBe(400);
  });

  it("returns 500 with Error message when insert fails", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(null);

    mockInsert.mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockRejectedValue(new Error("Insert constraint violation")),
      }),
    });

    const { logError } = await import("@playa-os/portal-infra/errors/logger");
    const res = await POST(makePostRequest({ firstName: "Fail", lastName: "User", email: "fail@example.com" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Insert constraint violation");
    expect(logError).toHaveBeenCalled();
  });

  it("returns 500 with generic message for non-Error throw", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(null);

    mockInsert.mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockRejectedValue("string error"),
      }),
    });

    const res = await POST(makePostRequest({ firstName: "Fail", lastName: "User", email: "fail@example.com" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to create member");
  });

  it("returns 400 when only firstName and email provided (missing lastName)", async () => {
    mockAdminAuth();
    const res = await POST(makePostRequest({ firstName: "Test", email: "test@example.com" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when only lastName and email provided (missing firstName)", async () => {
    mockAdminAuth();
    const res = await POST(makePostRequest({ lastName: "User", email: "test@example.com" }));
    expect(res.status).toBe(400);
  });

  it("returns 402 + propagates the upgrade message when checkPlanLimit throws (PLA-390 gate)", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(null);
    const { PlanLimitError } = await import("@playa-os/portal-infra/errors");
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(checkPlanLimit).mockRejectedValueOnce(
      new PlanLimitError({ limitName: "members", currentCount: 10, maxAllowed: 10, planName: "Free" }),
    );

    const res = await POST(makePostRequest({ firstName: "Over", lastName: "Cap", email: "over@example.com" }));

    expect(res.status).toBe(402);
    expect(mockInsert).not.toHaveBeenCalled();
    // The user-facing upgrade message must reach the client — clients drive
    // the upgrade prompt off this string.
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("Free plan allows 10 members");
  });

  it("skips checkPlanLimit when status is 'inactive' (PLA-390 gate)", async () => {
    mockAdminAuth();
    mockQueryProfilesFindFirst.mockResolvedValue(null);
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(checkPlanLimit).mockClear();

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-user-2" }]);
    mockInsert.mockReturnValue({ values: vi.fn().mockReturnValue({ returning: returningMock }) });

    await POST(
      makePostRequest({ firstName: "Test", lastName: "User", email: "inactive@example.com", status: "inactive" }),
    );

    expect(checkPlanLimit).not.toHaveBeenCalled();
  });

  it("allows super_admin to create members", async () => {
    mockRequireAdminContext.mockResolvedValueOnce({
      orgId: "org-1",
      userId: "sa-1",
      profileId: "sa-1",
      role: "super_admin",
      email: "sa@example.com",
    });
    mockQueryProfilesFindFirst.mockResolvedValue(null);

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-user-5" }]);
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ firstName: "New", lastName: "Member", email: "new-sa@example.com" }));
    expect(res.status).toBe(201);
  });
});

it("uses the same escaped name/email search for paginated rows and totals", async () => {
  vi.clearAllMocks();
  mockAdminAuth();
  mockGetRequestEventScope.mockResolvedValue({ kind: "annual", year: 2031 });
  mockQueryProfilesFindMany.mockResolvedValue([]);
  mockCountQuery(0);
  await GET(makeGetRequest({ q: "  Jo%_  ", offset: "2", limit: "7" }));
  const args = mockQueryProfilesFindMany.mock.calls.at(-1)?.[0];
  const query = new PgDialect().sqlToQuery(args.where);
  expect(query.sql).toContain("word_similarity");
  expect(query.params).toContain("%Jo\\%\\_%");
  expect(query.params).toContain("org-1");
  expect(args.limit).toBe(7);
  expect(args.offset).toBe(2);
  const chain = mockSelectFrom.mock.results[0].value;
  expect(new PgDialect().sqlToQuery(chain.from().where.mock.calls[0][0])).toEqual(query);
});
