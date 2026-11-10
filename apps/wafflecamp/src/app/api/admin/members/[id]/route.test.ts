import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

const api = vi.hoisted(() => ({ session: vi.fn(), operation: vi.fn(), detail: vi.fn() }));
vi.mock("@/lib/playaos/client", () => ({
  getPlayaos: () => ({
    session: { getCurrentMember: api.session },
    members: { adminOperation: api.operation, adminDetail: api.detail },
  }),
}));
// --- Mocks ---

const mockServiceFrom = vi.fn();
const mockServiceAuth = {
  admin: {
    deleteUser: vi.fn(),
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

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockServiceFrom, auth: mockServiceAuth }),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET, PATCH, DELETE } = await import("./route");

const MEMBER_ID = "00000000-0000-0000-0000-000000000001";

function makeRequest(method: string, body?: Record<string, unknown>): NextRequest {
  const init: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
  };
  if (body) init.body = JSON.stringify(body);
  return new Request(`http://localhost/api/admin/members/${MEMBER_ID}`, init) as unknown as NextRequest;
}

function mockAdminAuth(adminId = "admin-1", adminRoles: string[] = [], isDeveloper = false) {
  mockUserFrom.mockReturnValue({
    select: () => ({
      eq: () => ({
        single: () => ({
          data: { role: "admin", admin_roles: adminRoles, is_developer: isDeveloper },
          error: null,
        }),
      }),
    }),
  });

  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: adminId } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: { from: mockUserFrom } as any,
    error: null,
  });
}

function mockSuperAdminAuth(adminId = "super-admin-1") {
  mockAdminAuth(adminId, ["super_admin"]);
}

const promiseParams = Promise.resolve({ id: MEMBER_ID });

const sampleProfile = {
  id: MEMBER_ID,
  name: "Test User",
  first_name: "Test",
  last_name: "User",
  email: "test@example.com",
  phone: "555-1234",
  role: "member",
  status: "active",
  admin_roles: null,
  playa_name: "Waffles",
  bio: "Test bio",
  profile_photo_path: null,
  is_attending_this_year: true,
  arrival_date: "2026-08-25",
  departure_date: "2026-09-02",
  arrival_time: null,
  departure_time: null,
  transport_mode: "personal_vehicle",
  is_build_week: false,
  build_arrival_date: null,
  is_strike: false,
  dietary_restrictions: [],
  other_allergies: null,
  has_epipen: false,
  wants_bike_rental: false,
  bike_type_preference: null,
  tshirt_size: "M",
  cook_or_clean_preference: null,
  social_media: null,
  show_socials_in_directory: false,
  directory_name_display: "name",
  emergency_contact_name: "Jane User",
  emergency_contact_relationship: "Spouse",
  emergency_contact_phone: "555-5678",
  home_city: "San Francisco",
  birthday: "1990-01-15",
  years_attended: [2024, 2025],
  team_interests: ["kitchen"],
  invited_at: null,
  created_at: "2026-01-01",
};

// =============================================================================
// GET /api/admin/members/:id
// =============================================================================

describe("GET /api/admin/members/:id", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await GET(makeRequest("GET"), { params: promiseParams });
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
    const res = await GET(makeRequest("GET"), { params: promiseParams });
    expect(res.status).toBe(403);
  });

  it("returns 404 if member not found", async () => {
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: null, error: null }),
            }),
          }),
        };
      }
      if (table === "member_camp_years") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => ({ data: null, error: null }),
              }),
              order: () => ({ data: [], error: null }),
            }),
          }),
        };
      }
      return {};
    });
    const res = await GET(makeRequest("GET"), { params: promiseParams });
    expect(res.status).toBe(404);
  });

  it("returns full member profile", async () => {
    mockAdminAuth();
    const sampleCampYear = {
      arrival_date: "2026-08-25",
      departure_date: "2026-09-02",
      arrival_time: null,
      departure_time: null,
      transport_mode: "personal_vehicle",
      is_build_week: false,
      build_arrival_date: null,
      is_strike: false,
      wants_bike_rental: false,
      bike_type_preference: null,
      cook_or_clean_preference: null,
      ticket_status: null,
      ticket_confirmation_number: null,
    };
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: sampleProfile, error: null }),
            }),
          }),
        };
      }
      if (table === "member_camp_years") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => ({ data: sampleCampYear, error: null }),
              }),
              order: () => ({ data: [{ year: 2024 }, { year: 2025 }], error: null }),
            }),
          }),
        };
      }
      return {};
    });

    const res = await GET(makeRequest("GET"), { params: promiseParams });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe(MEMBER_ID);
    expect(body.firstName).toBe("Test");
    expect(body.playaName).toBe("Waffles");
    expect(body.emergencyContactName).toBe("Jane User");
    expect(body.yearsAttended).toEqual([2024, 2025]);
  });
});

// =============================================================================
// PATCH /api/admin/members/:id
// =============================================================================

describe("PATCH /api/admin/members/:id", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid action", async () => {
    mockAdminAuth();
    const res = await PATCH(makeRequest("PATCH", { action: "invalid" }), { params: promiseParams });
    expect(res.status).toBe(400);
  });

  it("returns 404 if member not found", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: null, error: null }),
        }),
      }),
    });
    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(404);
  });

  it("updates role successfully (super admin promoting to admin)", async () => {
    mockSuperAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID, role: "member", status: "active" }, error: null }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: null }),
        }),
      };
    });

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.action).toBe("update_role");
    expect(body.role).toBe("admin");
  });

  it("rejects non-super-admin promoting to admin", async () => {
    mockAdminAuth("admin-1", ["membership"]);
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: { id: MEMBER_ID, role: "member", status: "active" }, error: null }),
        }),
      }),
    });

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(403);
  });

  it("rejects super_admin as a role value (it is now an admin_role)", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: { id: MEMBER_ID, role: "member", status: "active" }, error: null }),
        }),
      }),
    });

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "super_admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(400);
  });

  it("updates status successfully", async () => {
    mockAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID, role: "member", status: "active" }, error: null }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: null }),
        }),
      };
    });

    const res = await PATCH(makeRequest("PATCH", { action: "update_status", status: "inactive" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.action).toBe("update_status");
  });

  it("edits profile fields", async () => {
    mockAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID, role: "member", status: "active" }, error: null }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: null }),
        }),
      };
    });

    const res = await PATCH(
      makeRequest("PATCH", { action: "edit_profile", firstName: "Updated", playaName: "NewName" }),
      { params: promiseParams },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.action).toBe("edit_profile");
  });

  it("updates edit_profile with lastName, phone, and bio (lines 197, 198, 200 TRUE arms)", async () => {
    mockAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID, role: "member", status: "active" }, error: null }),
            }),
          }),
        };
      }
      return { update: () => ({ eq: () => ({ error: null }) }) };
    });
    const res = await PATCH(
      makeRequest("PATCH", { action: "edit_profile", lastName: "Smith", phone: "555-9999", bio: "Hello world" }),
      { params: promiseParams },
    );
    expect(res.status).toBe(200);
    expect((await res.json()).action).toBe("edit_profile");
  });

  it("returns 400 for edit_profile with no fields", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: { id: MEMBER_ID, role: "member", status: "active" }, error: null }),
        }),
      }),
    });

    const res = await PATCH(makeRequest("PATCH", { action: "edit_profile" }), { params: promiseParams });
    expect(res.status).toBe(400);
  });

  it("updates admin roles (super admin only)", async () => {
    mockSuperAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID, role: "admin", status: "active" }, error: null }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: null }),
        }),
      };
    });

    const res = await PATCH(
      makeRequest("PATCH", { action: "update_admin_roles", adminRoles: ["finance", "operations"] }),
      { params: promiseParams },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.adminRoles).toEqual(["finance", "operations"]);
  });

  it("rejects non-super-admin updating admin roles", async () => {
    mockAdminAuth("admin-1", ["membership"]);
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: { id: MEMBER_ID, role: "admin", status: "active" }, error: null }),
        }),
      }),
    });

    const res = await PATCH(makeRequest("PATCH", { action: "update_admin_roles", adminRoles: ["finance"] }), {
      params: promiseParams,
    });
    expect(res.status).toBe(403);
  });

  it("rejects invalid admin role values", async () => {
    mockSuperAdminAuth();
    const res = await PATCH(
      makeRequest("PATCH", { action: "update_admin_roles", adminRoles: ["kitchen", "invalid"] }),
      { params: promiseParams },
    );
    expect(res.status).toBe(400);
  });
});

// =============================================================================
// DELETE /api/admin/members/:id
// =============================================================================

describe("DELETE /api/admin/members/:id", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(401);
  });

  it("returns 403 if not admin (line 243 TRUE arm)", async () => {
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
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({ error: "Admin access required" });
  });

  it("returns 404 if member not found", async () => {
    mockAdminAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: null, error: null }),
        }),
      }),
    });
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(404);
  });

  it("prevents self-deletion", async () => {
    mockAdminAuth(MEMBER_ID); // admin ID matches the target member ID
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(400);
  });

  it("deletes member successfully", async () => {
    mockAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // select profiles
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID }, error: null }),
            }),
          }),
        };
      }
      // FK cleanup: delete or update (shared module uses .in() not .eq())
      return {
        delete: () => ({
          in: () => ({ error: null }),
        }),
        update: () => ({
          in: () => ({ error: null }),
        }),
      };
    });
    mockServiceAuth.admin.deleteUser.mockResolvedValue({ error: null });

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  it("returns 500 when deleteUser fails", async () => {
    mockAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID }, error: null }),
            }),
          }),
        };
      }
      return {
        delete: () => ({ in: () => ({ error: null }) }),
        update: () => ({ in: () => ({ error: null }) }),
      };
    });
    mockServiceAuth.admin.deleteUser.mockResolvedValue({ error: new Error("Auth delete failed") });

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Auth delete failed");
  });

  it("returns generic message when deleteUser error is not an Error instance", async () => {
    mockAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID }, error: null }),
            }),
          }),
        };
      }
      return {
        delete: () => ({ in: () => ({ error: null }) }),
        update: () => ({ in: () => ({ error: null }) }),
      };
    });
    mockServiceAuth.admin.deleteUser.mockResolvedValue({ error: { message: "non-Error object" } });

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to delete member");
  });
});

// =============================================================================
// Additional branch coverage
// =============================================================================

describe("GET /api/admin/members/:id — additional branches", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 404 when profileResult.error is set", async () => {
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: null, error: { message: "DB error" } }),
            }),
          }),
        };
      }
      if (table === "member_camp_years") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              order: () => ({ data: [], error: null }),
            }),
          }),
        };
      }
      return {};
    });
    const res = await GET(makeRequest("GET"), { params: promiseParams });
    expect(res.status).toBe(404);
  });

  it("returns isAttendingThisYear=false and null campYear fields when campYear is null", async () => {
    mockAdminAuth();
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: sampleProfile, error: null }),
            }),
          }),
        };
      }
      if (table === "member_camp_years") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
              order: () => ({ data: [], error: null }),
            }),
          }),
        };
      }
      return {};
    });
    const res = await GET(makeRequest("GET"), { params: promiseParams });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.isAttendingThisYear).toBe(false);
    expect(body.arrivalDate).toBeNull();
    expect(body.departureDate).toBeNull();
    expect(body.isBuildWeek).toBeNull();
    expect(body.wantsBikeRental).toBeNull();
    expect(body.ticketStatus).toBeNull();
  });
});

describe("PATCH /api/admin/members/:id — additional branches", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 403 if caller is not admin (adminProfile role not in ADMIN_LEVEL_ROLES)", async () => {
    mockUserFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: { role: "member", admin_roles: null, is_developer: false }, error: null }),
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
    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "member" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(403);
  });

  it("returns 500 with error message when update_role DB update fails", async () => {
    mockSuperAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID, role: "member", status: "active" }, error: null }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: new Error("Role update failed") }),
        }),
      };
    });
    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "member" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Role update failed");
  });

  it("returns 500 with error message when update_status DB update fails", async () => {
    mockAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID, role: "member", status: "active" }, error: null }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: new Error("Status update failed") }),
        }),
      };
    });
    const res = await PATCH(makeRequest("PATCH", { action: "update_status", status: "inactive" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Status update failed");
  });

  it("returns 500 with error message when edit_profile DB update fails", async () => {
    mockAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID, role: "member", status: "active" }, error: null }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: new Error("Profile update failed") }),
        }),
      };
    });
    const res = await PATCH(makeRequest("PATCH", { action: "edit_profile", firstName: "New" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Profile update failed");
  });

  it("returns 500 with error message when update_admin_roles DB update fails", async () => {
    mockSuperAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID, role: "admin", status: "active" }, error: null }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: new Error("Admin roles update failed") }),
        }),
      };
    });
    const res = await PATCH(makeRequest("PATCH", { action: "update_admin_roles", adminRoles: ["finance"] }), {
      params: promiseParams,
    });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Admin roles update failed");
  });

  it("returns generic error message when thrown error is not an Error instance", async () => {
    mockAdminAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { id: MEMBER_ID, role: "member", status: "active" }, error: null }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: "plain string error" }),
        }),
      };
    });
    const res = await PATCH(makeRequest("PATCH", { action: "update_status", status: "inactive" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to update member");
  });
});

// ---------------------------------------------------------------------------
// Branch coverage tests
// ---------------------------------------------------------------------------

describe("GET /api/admin/members/:id — branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // --- Branch: error || "Unauthorized" right side (user null, error null) ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeRequest("GET"), { params: promiseParams });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });
});

describe("PATCH /api/admin/members/:id — branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // --- Branch: error || "Unauthorized" right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "member" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  // --- Branch: !adminProfile?.role true (adminProfile is null, no profile returned) ---
  it("returns 403 when adminProfile is null (no profile found for user)", async () => {
    mockUserFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: null, error: null }),
        }),
      }),
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-no-profile" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockUserFrom } as any,
      error: null,
    });
    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "member" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("Admin access required");
  });

  // --- Branch: (adminProfile.admin_roles as string[] | null) ?? [] right side (null admin_roles) ---
  it("treats null admin_roles as empty array via ?? [] (non-super-admin result)", async () => {
    // admin_roles null → ?? [] → isSuperAdmin([], false) → false → non-super-admin
    mockUserFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: { role: "admin", admin_roles: null, is_developer: false },
            error: null,
          }),
        }),
      }),
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "admin-null-roles" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: { from: mockUserFrom } as any,
      error: null,
    });
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: { id: MEMBER_ID, role: "member", status: "active" }, error: null }),
        }),
      }),
    });

    // Promoting to "admin" requires super admin — with null admin_roles → not super admin → 403
    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("Only super admins can promote to admin");
  });
});

describe("DELETE /api/admin/members/:id — branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // --- Branch: error || "Unauthorized" right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });
});

describe("admin member REST cutover", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
    mockAdminAuth();
    api.session.mockResolvedValue({ id: "admin-profile", role: "admin", adminRoles: [], isDeveloper: false });
    api.operation.mockResolvedValue({ success: true });
  });
  afterEach(() => vi.unstubAllEnvs());
  it("routes demotions through server privilege checks with no legacy fallback", async () => {
    api.operation.mockRejectedValue(new Error("Only super admins can remove access"));
    const response = await PATCH(makeRequest("PATCH", { action: "update_role", role: "member" }), {
      params: Promise.resolve({ id: MEMBER_ID }),
    });
    expect(response.status).toBe(500);
    expect(api.operation).toHaveBeenCalledWith({ action: "role", profileId: MEMBER_ID, role: "member" });
    expect(mockServiceFrom).not.toHaveBeenCalled();
  });
  it("preserves stricter mobile super-admin gate for all admin-role changes", async () => {
    const response = await PATCH(makeRequest("PATCH", { action: "update_admin_roles", adminRoles: ["finance"] }), {
      params: Promise.resolve({ id: MEMBER_ID }),
    });
    expect(response.status).toBe(403);
    expect(api.operation).not.toHaveBeenCalled();
  });
  it("prevents self-deletion using the API profile identity", async () => {
    const response = await DELETE(makeRequest("DELETE"), { params: Promise.resolve({ id: "admin-profile" }) });
    expect(response.status).toBe(400);
    expect(api.operation).not.toHaveBeenCalled();
    expect(mockServiceAuth.admin.deleteUser).not.toHaveBeenCalled();
  });
  it("sends partial profile edits without overwriting unrelated fields", async () => {
    const response = await PATCH(makeRequest("PATCH", { action: "edit_profile", phone: "123" }), {
      params: Promise.resolve({ id: MEMBER_ID }),
    });
    expect(response.status).toBe(200);
    expect(api.operation).toHaveBeenCalledWith({ action: "profile", profileId: MEMBER_ID, profile: { phone: "123" } });
  });
});
