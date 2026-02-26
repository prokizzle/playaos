import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockServiceFrom = vi.fn();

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
  createServiceClient: () => ({ from: mockServiceFrom }),
}));

vi.mock("@/lib/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: vi.fn(),
}));

vi.mock("@/lib/services/fee-calculator", () => ({
  calculateMemberFees: vi.fn().mockResolvedValue({
    feeTierId: "tier-1",
    finalAmount: 500,
    discountCodeId: null,
  }),
  updateMemberFees: vi.fn().mockResolvedValue(undefined),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET, POST, PATCH, DELETE } = await import("./route");

function makeRequest(method: string, body?: Record<string, unknown>): NextRequest {
  const init: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
  };
  if (body) init.body = JSON.stringify(body);
  return new Request("http://localhost/api/member/shelter", init) as unknown as NextRequest;
}

function mockAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: {} as any,
    error: null,
  });
}

// =============================================================================
// GET /api/member/shelter
// =============================================================================

describe("GET /api/member/shelter", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(401);
  });

  it("returns shelters and user assignments", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // shelter_assignments query
        return {
          select: () => ({
            eq: () => ({
              data: [
                {
                  id: "assign-1",
                  shelter_id: "shelter-1",
                  is_owner: true,
                  status: "confirmed",
                  shelters: {
                    id: "shelter-1",
                    name: "My RV",
                    shelter_type: "rv",
                    max_occupants: 2,
                    owner_user_id: "user-1",
                    rv_length_ft: 30,
                    rv_amperage: 50,
                    shelter_length_ft: null,
                    shelter_width_ft: null,
                    shelter_height_ft: null,
                    needs_power: true,
                    needs_pumping: true,
                    shelter_description: null,
                    year: new Date().getFullYear(),
                  },
                },
              ],
              error: null,
            }),
          }),
        };
      }
      // shelters query
      return {
        select: () => ({
          eq: () => ({
            order: () => ({
              data: [
                {
                  id: "shelter-1",
                  name: "My RV",
                  shelter_type: "rv",
                  max_occupants: 2,
                  owner_user_id: "user-1",
                  shelter_assignments: [{ count: 1 }],
                },
              ],
              error: null,
            }),
          }),
        }),
      };
    });

    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.shelters).toHaveLength(1);
    expect(body.myAssignments).toHaveLength(1);
    expect(body.myAssignments[0].isOwner).toBe(true);
  });
});

// =============================================================================
// POST /api/member/shelter (create)
// =============================================================================

describe("POST /api/member/shelter", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await POST(makeRequest("POST", { shelterType: "tent" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid body", async () => {
    mockAuth();
    const res = await POST(makeRequest("POST", {}));
    expect(res.status).toBe(400);
  });

  it("returns 409 if user already has a shelter this year", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            single: () => ({ data: { id: "existing" }, error: null }),
          }),
        }),
      }),
    });

    const res = await POST(
      makeRequest("POST", {
        shelterType: "tent",
        maxOccupants: 1,
        shelterLengthFt: 10,
        shelterWidthFt: 8,
        shelterHeightFt: 6,
      }),
    );
    expect(res.status).toBe(409);
  });

  it("creates a tent shelter successfully", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // Check existing shelter
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: () => ({ data: null, error: null }),
              }),
            }),
          }),
        };
      }
      if (callCount === 2) {
        // Insert shelter
        return {
          insert: () => ({
            select: () => ({
              single: () => ({ data: { id: "new-shelter" }, error: null }),
            }),
          }),
        };
      }
      if (callCount === 3) {
        // Insert assignment
        return {
          insert: () => ({ error: null }),
        };
      }
      // Get profile name for notification
      return {
        select: () => ({
          eq: () => ({
            single: () => ({ data: { name: "Test User" }, error: null }),
          }),
        }),
      };
    });

    const res = await POST(
      makeRequest("POST", {
        shelterType: "tent",
        name: "My Tent",
        maxOccupants: 2,
        shelterLengthFt: 10,
        shelterWidthFt: 8,
        shelterHeightFt: 6,
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.shelterId).toBe("new-shelter");
  });
});

// =============================================================================
// PATCH /api/member/shelter (update)
// =============================================================================

describe("PATCH /api/member/shelter", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await PATCH(makeRequest("PATCH", { shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 404 if shelter not found", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: null, error: null }),
        }),
      }),
    });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-0000-0000-000000000001",
        name: "Updated",
      }),
    );
    expect(res.status).toBe(404);
  });

  it("returns 403 if not the owner", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: { id: "shelter-1", owner_user_id: "other-user", shelter_type: "tent" },
            error: null,
          }),
        }),
      }),
    });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-0000-0000-000000000001",
        name: "Updated",
      }),
    );
    expect(res.status).toBe(403);
  });

  it("updates shelter name successfully", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // Verify ownership
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: { id: "shelter-1", owner_user_id: "user-1", shelter_type: "tent" },
                error: null,
              }),
            }),
          }),
        };
      }
      if (callCount === 2) {
        // Update
        return {
          update: () => ({
            eq: () => ({ error: null }),
          }),
        };
      }
      // Profile for notification
      return {
        select: () => ({
          eq: () => ({
            single: () => ({ data: { name: "Test User" }, error: null }),
          }),
        }),
      };
    });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-0000-0000-000000000001",
        name: "Updated Tent",
      }),
    );
    expect(res.status).toBe(200);
  });
});

// =============================================================================
// DELETE /api/member/shelter
// =============================================================================

describe("DELETE /api/member/shelter", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 404 if shelter not found", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: null, error: null }),
        }),
      }),
    });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(404);
  });

  it("returns 403 if not the owner", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: {
              id: "shelter-1",
              owner_user_id: "other-user",
              shelter_type: "tent",
              rv_amperage: null,
              name: "Other Tent",
            },
            error: null,
          }),
        }),
      }),
    });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(403);
  });

  it("deletes shelter successfully", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // Verify ownership
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  id: "shelter-1",
                  owner_user_id: "user-1",
                  shelter_type: "tent",
                  rv_amperage: null,
                  name: "My Tent",
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (callCount === 2) {
        // Delete
        return {
          delete: () => ({
            eq: () => ({ error: null }),
          }),
        };
      }
      // Profile for notification
      return {
        select: () => ({
          eq: () => ({
            single: () => ({ data: { name: "Test User" }, error: null }),
          }),
        }),
      };
    });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });
});
