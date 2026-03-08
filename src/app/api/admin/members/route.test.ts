import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockQueryProfilesFindMany = vi.fn();
const mockQueryProfilesFindFirst = vi.fn();
const mockQueryMemberCampYearsFindMany = vi.fn();
const mockSelectFrom = vi.fn();
const mockInsert = vi.fn();

vi.mock("@/lib/api/auth", () => ({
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

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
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

const { getAuthenticatedUser } = await import("@/lib/api/auth");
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

function mockCountQuery(count: number) {
  const whereMock = vi.fn().mockResolvedValue([{ count }]);
  const fromMock = vi.fn().mockReturnValue({ where: whereMock });
  mockSelectFrom.mockReturnValue({ from: fromMock });
}

// =============================================================================
// GET /api/admin/members
// =============================================================================

describe("GET /api/admin/members", () => {
  beforeEach(() => vi.clearAllMocks());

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

    const { logError } = await import("@/lib/errors/logger");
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
});
