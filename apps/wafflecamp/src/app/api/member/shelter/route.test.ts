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
const { calculateMemberFees, updateMemberFees } = await import("@/lib/services/fee-calculator");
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

  it("returns empty lists when the member has no current-year assignments or shelters", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              data: [
                {
                  id: "assign-old",
                  shelter_id: "old-shelter",
                  is_owner: false,
                  status: "pending",
                  shelters: { id: "old-shelter", year: new Date().getFullYear() - 1 },
                },
                {
                  id: "assign-missing",
                  shelter_id: "missing-shelter",
                  is_owner: false,
                  status: "pending",
                  shelters: null,
                },
              ],
              error: null,
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            order: () => ({ data: null, error: null }),
          }),
        }),
      };
    });

    const res = await GET(makeRequest("GET"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ shelters: [], myAssignments: [] });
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

  it("creates an RV shelter and recalculates addon fees", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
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
        return {
          insert: vi.fn((row) => {
            expect(row.name).toBeNull();
            expect(row.shelter_description).toBeNull();
            return {
              select: () => ({
                single: () => ({ data: { id: "new-rv" }, error: null }),
              }),
            };
          }),
        };
      }
      if (callCount === 3) {
        return { insert: () => ({ error: null }) };
      }
      return {
        select: () => ({
          eq: () => ({
            single: () => ({ data: null, error: null }),
          }),
        }),
      };
    });

    const res = await POST(
      makeRequest("POST", {
        shelterType: "rv",
        name: "",
        maxOccupants: 2,
        rvLengthFt: 30,
        rvAmperage: 50,
        needsPower: true,
        needsPumping: true,
        shelterDescription: "",
      }),
    );

    expect(res.status).toBe(201);
    expect(calculateMemberFees).toHaveBeenCalledWith("user-1", "rv", 50, null);
    expect(updateMemberFees).toHaveBeenCalledWith("user-1", "tier-1", 500, null, "addon");
  });

  it("returns 500 when shelter insertion fails", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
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
      return {
        insert: () => ({
          select: () => ({
            single: () => ({ data: null, error: new Error("insert failed") }),
          }),
        }),
      };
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

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "insert failed" });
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

  it("returns 400 for invalid update bodies", async () => {
    mockAuth();

    const res = await PATCH(makeRequest("PATCH", { shelterId: "not-a-uuid" }));

    expect(res.status).toBe(400);
  });

  it("returns 400 when no update fields are provided", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: {
              id: "shelter-1",
              owner_user_id: "user-1",
              shelter_type: "rv",
              shelter_length_ft: null,
              shelter_width_ft: null,
              shelter_height_ft: null,
              shelter_description: null,
            },
            error: null,
          }),
        }),
      }),
    });

    const res = await PATCH(makeRequest("PATCH", { shelterId: "00000000-0000-0000-0000-000000000001" }));

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "No fields to update" });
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

  it("updates RV fee fields and recalculates addon fees", async () => {
    mockAuth();
    let callCount = 0;
    const update = vi.fn(() => ({ eq: () => ({ error: null }) }));
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  id: "shelter-1",
                  owner_user_id: "user-1",
                  shelter_type: "rv",
                  shelter_length_ft: null,
                  shelter_width_ft: null,
                  shelter_height_ft: null,
                  shelter_description: null,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (callCount === 2) return { update };
      return {
        select: () => ({
          eq: () => ({
            single: () => ({ data: { name: "Test User" }, error: null }),
          }),
        }),
      };
    });

    const rvRes = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-0000-0000-000000000001",
        rvLengthFt: 32,
        rvAmperage: 30,
      }),
    );

    expect(rvRes.status).toBe(200);
    expect(update).toHaveBeenCalledWith({ rv_length_ft: 32, rv_amperage: 30 });
    expect(calculateMemberFees).toHaveBeenCalledWith("user-1", "rv", 30, null);
    expect(updateMemberFees).toHaveBeenCalledWith("user-1", "tier-1", 500, null, "addon");
  });

  it("updates car dimensions and utility fields", async () => {
    mockAuth();
    let callCount = 0;
    const update = vi.fn(() => ({ eq: () => ({ error: null }) }));
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  id: "shelter-2",
                  owner_user_id: "user-1",
                  shelter_type: "car",
                  shelter_length_ft: 15,
                  shelter_width_ft: 6,
                  shelter_height_ft: 5,
                  shelter_description: null,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (callCount === 2) return { update };
      return {
        select: () => ({
          eq: () => ({
            single: () => ({ data: { name: "Test User" }, error: null }),
          }),
        }),
      };
    });

    const carRes = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-0000-0000-000000000002",
        needsPower: true,
        needsPumping: false,
        shelterLengthFt: 16,
      }),
    );

    expect(carRes.status).toBe(200);
    expect(update).toHaveBeenCalledWith({
      shelter_length_ft: 16,
      needs_power: true,
      needs_pumping: false,
    });
  });

  it("updates other shelter descriptions and returns 500 on update errors", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  id: "shelter-1",
                  owner_user_id: "user-1",
                  shelter_type: "other",
                  shelter_length_ft: null,
                  shelter_width_ft: null,
                  shelter_height_ft: null,
                  shelter_description: "Old",
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: new Error("update failed") }),
        }),
      };
    });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-0000-0000-000000000001",
        shelterDescription: "Updated",
      }),
    );

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "update failed" });
  });

  it("allows name-only updates when a dimensioned shelter has legacy null dimensions", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  id: "shelter-1",
                  owner_user_id: "user-1",
                  shelter_type: "tent",
                  shelter_length_ft: null,
                  shelter_width_ft: null,
                  shelter_height_ft: null,
                  shelter_description: null,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (callCount === 2) {
        return {
          update: () => ({
            eq: () => ({ error: null }),
          }),
        };
      }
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
        name: "Legacy Tent",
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

  it("returns 400 for invalid delete bodies", async () => {
    mockAuth();

    const res = await DELETE(makeRequest("DELETE", { shelterId: "not-a-uuid" }));

    expect(res.status).toBe(400);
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

  it("deletes RV shelters, clears addon fees, and handles unnamed shelters", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  id: "shelter-1",
                  owner_user_id: "user-1",
                  shelter_type: "rv",
                  rv_amperage: 50,
                  name: null,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "fee_assignments") {
        return {
          delete: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({ error: null }),
              }),
            }),
          }),
        };
      }
      if (callCount === 3) {
        return {
          delete: () => ({
            eq: () => ({ error: null }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            single: () => ({ data: null, error: null }),
          }),
        }),
      };
    });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-0000-0000-000000000001" }));

    expect(res.status).toBe(200);
    expect(mockServiceFrom).toHaveBeenCalledWith("fee_assignments");
  });

  it("returns 500 when deleting the shelter fails", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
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
      return {
        delete: () => ({
          eq: () => ({ error: new Error("delete failed") }),
        }),
      };
    });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-0000-0000-000000000001" }));

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "delete failed" });
  });
});
