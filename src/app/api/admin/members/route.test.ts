import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockServiceFrom = vi.fn();
const mockServiceAuth = {
  admin: {
    inviteUserByEmail: vi.fn(),
    createUser: vi.fn(),
  },
};
const mockUserFrom = vi.fn();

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

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockServiceFrom, auth: mockServiceAuth }),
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
  mockUserFrom.mockReturnValue({
    select: () => ({
      eq: () => ({
        single: () => ({ data: { role: "admin" }, error: null }),
      }),
    }),
  });

  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "admin-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: { from: mockUserFrom } as any,
    error: null,
  });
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
    mockUserFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: { role: "member" }, error: null }),
        }),
      }),
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "member-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockUserFrom } as any,
      error: null,
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(403);
  });

  it("returns paginated member list", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        order: () => ({
          range: () => ({
            data: [
              {
                id: "user-1",
                name: "Test User",
                first_name: "Test",
                last_name: "User",
                email: "test@example.com",
                phone: null,
                role: "member",
                status: "active",
                admin_roles: null,
                is_attending_this_year: true,
                invited_at: null,
                created_at: "2026-01-01",
              },
            ],
            error: null,
            count: 1,
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(1);
    expect(body.members[0].firstName).toBe("Test");
    expect(body.total).toBe(1);
  });

  it("supports search by name/email", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        order: () => ({
          or: () => ({
            range: () => ({
              data: [
                {
                  id: "user-1",
                  name: "Jane Smith",
                  first_name: "Jane",
                  last_name: "Smith",
                  email: "jane@example.com",
                  phone: null,
                  role: "member",
                  status: "active",
                  admin_roles: null,
                  is_attending_this_year: true,
                  invited_at: null,
                  created_at: "2026-01-01",
                },
              ],
              error: null,
              count: 1,
            }),
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest({ q: "jane" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(1);
    expect(body.members[0].name).toBe("Jane Smith");
  });

  it("returns 500 and calls logError when query fails", async () => {
    mockAdminAuth();
    const postgrestError = { message: "relation does not exist", hint: null, details: "", code: "42P01" };
    mockServiceFrom.mockReturnValue({
      select: () => ({
        order: () => ({
          range: () => ({
            data: null,
            error: postgrestError,
            count: null,
          }),
        }),
      }),
    });

    const { logError } = await import("@/lib/errors/logger");
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch members");
    expect(logError).toHaveBeenCalledWith(postgrestError, { action: "GET /api/admin/members" });
  });

  it("supports role and status filters", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        order: () => ({
          eq: () => ({
            eq: () => ({
              range: () => ({
                data: [],
                error: null,
                count: 0,
              }),
            }),
          }),
        }),
      }),
    });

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

  it("creates user with invite", async () => {
    mockAdminAuth();
    mockServiceAuth.admin.inviteUserByEmail.mockResolvedValue({
      data: { user: { id: "new-user-1" } },
      error: null,
    });
    mockServiceFrom.mockReturnValue({
      update: () => ({
        eq: () => ({ error: null }),
      }),
    });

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
    mockServiceAuth.admin.createUser.mockResolvedValue({
      data: { user: { id: "new-user-2" } },
      error: null,
    });
    mockServiceFrom.mockReturnValue({
      update: () => ({
        eq: () => ({ error: null }),
      }),
    });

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
    mockServiceAuth.admin.createUser.mockResolvedValue({
      data: { user: null },
      error: { message: "A user with this email address has already been registered" },
    });

    const res = await POST(makePostRequest({ firstName: "Dupe", lastName: "User", email: "dupe@example.com" }));
    expect(res.status).toBe(409);
  });
});
