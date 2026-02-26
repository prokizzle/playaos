import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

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

function mockAdminAuth(adminId = "admin-1") {
  mockUserFrom.mockReturnValue({
    select: () => ({
      eq: () => ({
        single: () => ({ data: { role: "admin" }, error: null }),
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
  mockUserFrom.mockReturnValue({
    select: () => ({
      eq: () => ({
        single: () => ({ data: { role: "super_admin" }, error: null }),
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
  admin_title: null,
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

  it("updates role successfully", async () => {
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

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.action).toBe("update_role");
    expect(body.role).toBe("admin");
  });

  it("prevents non-super_admin from promoting to super_admin", async () => {
    mockAdminAuth(); // regular admin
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
    expect(res.status).toBe(403);
  });

  it("allows super_admin to promote to super_admin", async () => {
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

    const res = await PATCH(makeRequest("PATCH", { action: "update_role", role: "super_admin" }), {
      params: promiseParams,
    });
    expect(res.status).toBe(200);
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

  it("updates admin roles", async () => {
    mockAdminAuth();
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
      makeRequest("PATCH", { action: "update_admin_roles", adminRoles: ["kitchen", "placement"] }),
      { params: promiseParams },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.adminRoles).toEqual(["kitchen", "placement"]);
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
      // delete applications, delete shift_signups
      return {
        delete: () => ({
          eq: () => ({ error: null }),
        }),
      };
    });
    mockServiceAuth.admin.deleteUser.mockResolvedValue({ error: null });

    const res = await DELETE(makeRequest("DELETE"), { params: promiseParams });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });
});
