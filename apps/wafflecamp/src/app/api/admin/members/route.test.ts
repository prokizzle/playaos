import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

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
  logWarning: vi.fn(),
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
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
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
            }),
          }),
        };
      }
      // member_camp_years and shelter_assignments — return empty
      return {
        select: () => ({
          eq: () => ({
            in: () => ({ data: [], error: null }),
          }),
          in: () => ({ data: [], error: null }),
        }),
      };
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(1);
    expect(body.members[0].firstName).toBe("Test");
    expect(body.total).toBe(1);
  });

  it("uses member_camp_years inner join and year filters when attending=true", async () => {
    const currentYear = new Date().getFullYear();
    const mcyYearEq = vi.fn();
    const mcyResponseEq = vi.fn();
    mcyYearEq.mockReturnValue({
      eq: mcyResponseEq.mockReturnValue({
        range: () =>
          Promise.resolve({
            data: [
              {
                id: "a1",
                name: "Attend User",
                first_name: "Attend",
                last_name: "User",
                email: "a@example.com",
                phone: null,
                role: "member",
                status: "active",
                admin_roles: null,
                invited_at: null,
                created_at: "2026-01-01",
                member_camp_years: [
                  {
                    user_id: "a1",
                    year: currentYear,
                    attendance_response: "attending",
                    shelter_wizard_done: true,
                  },
                ],
              },
            ],
            error: null,
            count: 1,
          }),
      }),
    });

    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: (sel: string, _opts: { count: string }) => {
            expect(sel).toContain("member_camp_years!inner(");
            return {
              neq: () => ({
                order: () => ({
                  in: () => ({
                    in: () => ({
                      eq: mcyYearEq,
                    }),
                  }),
                }),
              }),
            };
          },
        };
      }
      return {
        select: () => ({
          eq: () => ({ in: () => ({ data: [], error: null }) }),
          in: () => ({ data: [], error: null }),
        }),
      };
    });

    const res = await GET(makeGetRequest({ attending: "true" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(1);
    expect(body.members[0].attendanceResponse).toBe("attending");
    expect(body.members[0].shelterWizardDone).toBe(true);
    expect(mcyYearEq).toHaveBeenCalledWith("member_camp_years.year", currentYear);
    expect(mcyResponseEq).toHaveBeenCalledWith("member_camp_years.attendance_response", "attending");
  });

  it("supports search by name/email", async () => {
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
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
              }),
            }),
          }),
        };
      }
      // member_camp_years and shelter_assignments — return empty
      return {
        select: () => ({
          eq: () => ({
            in: () => ({ data: [], error: null }),
          }),
          in: () => ({ data: [], error: null }),
        }),
      };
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
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
                    range: () => ({
                      data: null,
                      error: postgrestError,
                      count: null,
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            in: () => ({ data: [], error: null }),
          }),
          in: () => ({ data: [], error: null }),
        }),
      };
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
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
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
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            in: () => ({ data: [], error: null }),
          }),
          in: () => ({ data: [], error: null }),
        }),
      };
    });

    const res = await GET(makeGetRequest({ role: "admin", status: "active" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(0);
    expect(body.total).toBe(0);
  });

  it("response includes attendanceResponse, shelterWizardDone, shelterAssignmentStatus fields", async () => {
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
                    range: () => ({
                      data: [
                        {
                          id: "user-enriched-1",
                          name: "Enriched User",
                          first_name: "Enriched",
                          last_name: "User",
                          email: "enriched@example.com",
                          phone: null,
                          role: "member",
                          status: "active",
                          admin_roles: null,
                          invited_at: null,
                          created_at: "2026-01-01",
                          member_camp_years: [
                            {
                              user_id: "user-enriched-1",
                              year: new Date().getFullYear(),
                              attendance_response: "attending",
                              shelter_wizard_done: true,
                            },
                          ],
                        },
                      ],
                      error: null,
                      count: 1,
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "member_camp_years") {
        throw new Error('Unexpected from("member_camp_years"): camp years come from profiles embed in this test');
      }
      if (table === "shelters") {
        return {
          select: () => ({
            eq: () => ({ data: [], error: null }),
          }),
        };
      }
      // shelter_assignments
      return {
        select: () => ({
          in: () => ({
            in: () => ({ data: [], error: null }),
          }),
        }),
      };
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(1);
    expect(body.members[0].attendanceResponse).toBe("attending");
    expect(body.members[0].shelterWizardDone).toBe(true);
    expect(body.members[0].shelterAssignmentStatus).toBeNull();
  });

  it("?attending=false excludes attending users via .not() filter", async () => {
    const attendingUserId = "user-attending-1";
    const mockNotFn = vi.fn().mockReturnValue({
      range: () => ({ data: [], error: null, count: 0 }),
    });

    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
                    not: mockNotFn,
                    range: () => ({ data: [], error: null, count: 0 }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "member_camp_years") {
        // Pre-filter query: .select("user_id").eq(year).eq(attendance_response)
        // Enrichment query: .select(...).eq(year).in(userIds)
        // Differentiate by checking what the second chained call is
        return {
          select: () => ({
            eq: () => ({
              // Pre-filter: second call is .eq() → returns { data, error }
              eq: () => ({ data: [{ user_id: attendingUserId }], error: null }),
              // Enrichment: second call is .in() → returns { data, error }
              in: () => ({ data: [], error: null }),
            }),
          }),
        };
      }
      if (table === "shelters") {
        return {
          select: () => ({
            eq: () => ({ data: [], error: null }),
          }),
        };
      }
      // shelter_assignments
      return {
        select: () => ({
          in: () => ({
            in: () => ({ data: [], error: null }),
          }),
        }),
      };
    });

    const res = await GET(makeGetRequest({ attending: "false" }));
    expect(res.status).toBe(200);
    // .not() should have been called to exclude attending users
    expect(mockNotFn).toHaveBeenCalledWith("id", "in", expect.stringContaining(attendingUserId));
  });

  it("quotes the search term so it cannot break or extend the filter tree", async () => {
    // Raw interpolation made `,` split the logic tree (PGRST100 500s —
    // WAFFLES-ADMIN-8Z) and let a caller append their own filter branches.
    const mockOrFn = vi.fn(() => ({ range: () => ({ data: [], error: null, count: 0 }) }));

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({ in: () => ({ or: mockOrFn }) }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({ in: () => ({ data: [], error: null }) }),
          in: () => ({ data: [], error: null }),
        }),
      };
    });

    const res = await GET(makeGetRequest({ q: ",o;a" }));

    expect(res.status).toBe(200);
    expect(mockOrFn).toHaveBeenCalledWith('name.ilike."%,o;a%",email.ilike."%,o;a%"');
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

  it("returns 500 with error message when createUser fails with non-duplicate error", async () => {
    mockAdminAuth();
    mockServiceAuth.admin.createUser.mockResolvedValue({
      data: { user: null },
      error: new Error("Service unavailable"),
    });

    const res = await POST(makePostRequest({ firstName: "Test", lastName: "User", email: "test@example.com" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Service unavailable");
  });

  it("returns generic error when non-Error is thrown", async () => {
    mockAdminAuth();
    mockServiceAuth.admin.createUser.mockResolvedValue({
      data: { user: null },
      error: { message: "plain object error" },
    });

    const res = await POST(makePostRequest({ firstName: "Test", lastName: "User", email: "test@example.com" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to invite user");
  });
});

// =============================================================================
// GET /api/admin/members — shelter status coverage
// =============================================================================

describe("GET /api/admin/members — shelter assignment status", () => {
  beforeEach(() => vi.clearAllMocks());

  it("prefers confirmed over pending shelter assignment for same member", async () => {
    const userId = "user-1";

    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
                    range: () => ({
                      data: [
                        {
                          id: userId,
                          name: "Test User",
                          first_name: "Test",
                          last_name: "User",
                          email: "test@example.com",
                          phone: null,
                          role: "member",
                          status: "active",
                          admin_roles: null,
                          invited_at: null,
                          created_at: "2026-01-01",
                          member_camp_years: [],
                        },
                      ],
                      error: null,
                      count: 1,
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "shelters") {
        return {
          select: () => ({
            eq: () => ({ data: [{ id: "shelter-1" }], error: null }),
          }),
        };
      }
      if (table === "shelter_assignments") {
        return {
          select: () => ({
            in: () => ({
              in: () => ({
                // Return two assignments for same user: pending first, then confirmed
                data: [
                  { user_id: userId, status: "pending" },
                  { user_id: userId, status: "confirmed" },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({ in: () => ({ data: [], error: null }) }),
          in: () => ({ data: [], error: null }),
        }),
      };
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members[0].shelterAssignmentStatus).toBe("confirmed");
  });
});

// =============================================================================
// Branch coverage tests
// =============================================================================

describe("GET /api/admin/members — branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // --- Line 35: `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Line 47: sortOrder=asc branch + line 48: valid sortBy column ---
  it("accepts sortOrder=asc and a valid sortBy column (line 47-48 branches)", async () => {
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
                    range: () => ({ data: [], error: null, count: 0 }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({ in: () => ({ data: [], error: null }) }),
          in: () => ({ data: [], error: null }),
        }),
      };
    });

    const res = await GET(makeGetRequest({ sortBy: "name", sortOrder: "asc" }));
    expect(res.status).toBe(200);
  });

  // --- Line 66: campYearError branch when attending=false ---
  it("returns 500 when the campYears read fails with attending=false (PLA-1189)", async () => {
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ data: null, error: { message: "campYear DB error" } }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({ in: () => ({ data: [], error: null }) }),
          in: () => ({ data: [], error: null }),
        }),
      };
    });

    const res = await GET(makeGetRequest({ attending: "false" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    // The route is now a thin adapter: the domain operation throws and the route
    // reports its generic message (the specific "attendance data" wording lived in
    // the branch that moved behind `members.listAdmin`).
    expect(body.error).toBe("Failed to fetch members");
  });

  // --- Line 102-103: attending=false with EMPTY exclude list (no .not() call) ---
  it("omits .not() filter when attending=false but no attending users exist (line 102-103 false branch)", async () => {
    const mockNotFn = vi.fn();
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ data: [], error: null }), // Empty attending list → exclude IDs = []
            }),
          }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
                    not: mockNotFn,
                    range: () => ({ data: [], error: null, count: 0 }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({ in: () => ({ data: [], error: null }) }),
          in: () => ({ data: [], error: null }),
        }),
      };
    });

    const res = await GET(makeGetRequest({ attending: "false" }));
    expect(res.status).toBe(200);
    // .not() should NOT have been called because the exclude list is empty
    expect(mockNotFn).not.toHaveBeenCalled();
  });

  // --- Line 123: `yearShelters ?? []` right side (null yearShelters, skips assignments fetch) ---
  it("handles null yearShelters gracefully (line 123 ?? branch)", async () => {
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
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
            }),
          }),
        };
      }
      if (table === "shelters") {
        return {
          select: () => ({
            eq: () => ({ data: null, error: null }), // null → yearShelterIds = []
          }),
        };
      }
      return { select: () => ({ in: () => ({ in: () => ({ data: [], error: null }) }) }) };
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members[0].shelterAssignmentStatus).toBeNull();
  });
});

describe("POST /api/admin/members — branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // --- Line 191: `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makePostRequest({ firstName: "Test", lastName: "User", email: "test@example.com" }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Line 230: `if (newUser.user)` false branch (user is null after success) ---
  it("returns 201 without updating profile when newUser.user is null (line 230 false branch)", async () => {
    mockAdminAuth();
    mockServiceAuth.admin.createUser.mockResolvedValue({
      data: { user: null }, // user is null — profile update skipped
      error: null,
    });

    const res = await POST(makePostRequest({ firstName: "Test", lastName: "User", email: "test@example.com" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBeUndefined(); // newUser.user?.id → undefined
  });

  // --- Line 200: `if (!firstName || !lastName || !email)` true branch ---
  it("returns 400 when firstName is missing", async () => {
    mockAdminAuth();
    const res = await POST(makePostRequest({ lastName: "User", email: "test@example.com" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("firstName, lastName, and email are required");
  });
});

// ---------------------------------------------------------------------------
// Additional GET branch coverage
// ---------------------------------------------------------------------------

describe("GET /api/admin/members — null-data branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // --- Line 70: `campYears || []` right side — null campYears, no error ---
  it("treats null campYears data as empty array when attending=false (line 70 || branch)", async () => {
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ data: null, error: null }), // null data → || [] right branch
            }),
          }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
                    range: () => ({ data: [], error: null, count: 0 }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return { select: () => ({ eq: () => ({ data: [], error: null }) }) };
    });
    const res = await GET(makeGetRequest({ attending: "false" }));
    // null campYears → exclude list is [] → no .not() filter → succeeds
    expect(res.status).toBe(200);
  });

  // --- Line 116: `members || []` right side — null members, no error ---
  it("treats null members data as empty array (line 116 || branch)", async () => {
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
                    range: () => ({ data: null, error: null, count: null }), // null members
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return { select: () => ({ eq: () => ({ data: [], error: null }) }) };
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toEqual([]);
  });

  // --- Line 130: `assignments ?? []` right side — yearShelterIds > 0 but null assignments ---
  it("treats null assignments as empty array when yearShelterIds non-empty (line 130 ?? branch)", async () => {
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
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
            }),
          }),
        };
      }
      if (table === "shelters") {
        return {
          select: () => ({
            eq: () => ({ data: [{ id: "shelter-1" }], error: null }), // non-empty yearShelterIds
          }),
        };
      }
      if (table === "shelter_assignments") {
        return {
          select: () => ({
            in: () => ({
              in: () => ({ data: null, error: null }), // null assignments → ?? [] right branch
            }),
          }),
        };
      }
      return { select: () => ({ eq: () => ({ data: [], error: null }) }) };
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    // null assignments → shelterStatusMap stays empty → shelterAssignmentStatus null
    expect(body.members[0].shelterAssignmentStatus).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Additional branch coverage
// ---------------------------------------------------------------------------

describe("GET /api/admin/members — shelter skip when confirmed already set (B26 arm1)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does not downgrade confirmed to confirmed (condition false when existing=confirmed and new=confirmed)", async () => {
    const userId = "user-1";
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            neq: () => ({
              order: () => ({
                in: () => ({
                  in: () => ({
                    range: () => ({
                      data: [
                        {
                          id: userId,
                          name: "Test User",
                          first_name: "Test",
                          last_name: "User",
                          email: "test@example.com",
                          phone: null,
                          role: "member",
                          status: "active",
                          admin_roles: null,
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
            }),
          }),
        };
      }
      if (table === "shelters") {
        return {
          select: () => ({
            eq: () => ({ data: [{ id: "shelter-1" }], error: null }),
          }),
        };
      }
      if (table === "shelter_assignments") {
        return {
          select: () => ({
            in: () => ({
              in: () => ({
                // Two confirmed entries for same user — second should be skipped (B26 arm1)
                data: [
                  { user_id: userId, status: "confirmed" },
                  { user_id: userId, status: "confirmed" },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({ in: () => ({ data: [], error: null }) }),
          in: () => ({ data: [], error: null }),
        }),
      };
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    // Still confirmed after skipping the duplicate
    expect(body.members[0].shelterAssignmentStatus).toBe("confirmed");
  });
});

describe("POST /api/admin/members — 403 when not admin (B40 arm0)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 403 when authenticated user is not an admin", async () => {
    // Setup non-admin user (role = "member" → hasProfileRole returns false)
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

    const res = await POST(makePostRequest({ firstName: "Alice", lastName: "Smith", email: "alice@example.com" }));
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({ error: "Admin access required" });
  });
});
