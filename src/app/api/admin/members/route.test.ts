import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockQueryProfilesFindMany = vi.fn();
const mockQueryProfilesFindFirst = vi.fn();
const mockQueryMemberCampYearsFindMany = vi.fn();
const mockSelectFrom = vi.fn();
const mockInsert = vi.fn();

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

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// PLA-390: gate added to POST. Default to no-op so existing happy-path
// tests pass; per-test overrides simulate the at-cap rejection.
vi.mock("@/lib/gates/plan-limits", () => ({
  checkPlanLimit: vi.fn().mockResolvedValue(undefined),
  // Pure predicate — preserve real behavior so callers' branch logic is testable.
  statusCountsAgainstMemberCap: (s: string) => s === "approved" || s === "active",
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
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

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { GET, POST } = await import("./route");

function makeGetRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/admin/members");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new Request(url.toString(), {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/admin/members", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAdminAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "admin-1",
      role: "admin",
      orgId: "org-1",
      email: "admin@example.com",
      name: "Admin User",
      clerkUserId: "clerk-admin-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

// Shelter rows for db.select().from(shelterAssignments).innerJoin(shelters).where(...)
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
    vi.clearAllMocks();
    // Default: no camp year or shelter data for any member
    mockQueryMemberCampYearsFindMany.mockResolvedValue([]);
    mockShelterSelectQuery([]);
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns 403 if not admin", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1", role: "member", orgId: "org-1" } as any,
      error: null,
    });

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
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: null,
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 403 when user role is null/undefined", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1", role: null, orgId: "org-1" } as any,
      error: null,
    });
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
    mockCountQuery(2);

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
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "sa-1", role: "super_admin", orgId: "org-1" } as any,
      error: null,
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

// =============================================================================
// POST /api/admin/members
// =============================================================================

describe("POST /api/admin/members", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await POST(makePostRequest({ firstName: "Test", lastName: "User", email: "test@example.com" }));
    expect(res.status).toBe(401);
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
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1", role: "member", orgId: "org-1" } as any,
      error: null,
    });

    const res = await POST(makePostRequest({ firstName: "New", lastName: "User", email: "new@example.com" }));
    expect(res.status).toBe(403);
  });

  it("returns 401 with 'Unauthorized' fallback when user is null and error is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: null,
    });

    const res = await POST(makePostRequest({ firstName: "Test", lastName: "User", email: "test@example.com" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 403 when user role is null/undefined", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1", role: null, orgId: "org-1" } as any,
      error: null,
    });

    const res = await POST(makePostRequest({ firstName: "New", lastName: "User", email: "new@example.com" }));
    expect(res.status).toBe(403);
  });

  it("creates user with explicit role and status", async () => {
    mockAdminAuth();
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
        status: "pending",
        phone: "555-1234",
      }),
    );
    expect(res.status).toBe(201);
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
    const { PlanLimitError } = await import("@playa-os/portal-infra/errors/errors");
    const { checkPlanLimit } = await import("@/lib/gates/plan-limits");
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
    const { checkPlanLimit } = await import("@/lib/gates/plan-limits");
    vi.mocked(checkPlanLimit).mockClear();

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-user-2" }]);
    mockInsert.mockReturnValue({ values: vi.fn().mockReturnValue({ returning: returningMock }) });

    await POST(
      makePostRequest({ firstName: "Test", lastName: "User", email: "inactive@example.com", status: "inactive" }),
    );

    expect(checkPlanLimit).not.toHaveBeenCalled();
  });

  it("allows super_admin to create members", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "sa-1", role: "super_admin", orgId: "org-1" } as any,
      error: null,
    });
    mockQueryProfilesFindFirst.mockResolvedValue(null);

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-user-5" }]);
    const valuesMock = vi.fn().mockReturnValue({ returning: returningMock });
    mockInsert.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ firstName: "New", lastName: "Member", email: "new-sa@example.com" }));
    expect(res.status).toBe(201);
  });
});
