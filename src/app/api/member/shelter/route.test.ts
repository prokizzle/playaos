import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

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

const mockFindFirstShelter = vi.fn();
const mockFindFirstProfile = vi.fn();
const mockSelectChain = vi.fn();
const mockInsertChain = vi.fn();
const mockUpdateChain = vi.fn();
const mockDeleteChain = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      shelters: { findFirst: (...args: unknown[]) => mockFindFirstShelter(...args) },
      profiles: { findFirst: (...args: unknown[]) => mockFindFirstProfile(...args) },
    },
    select: (...args: unknown[]) => mockSelectChain(...args),
    insert: (...args: unknown[]) => mockInsertChain(...args),
    update: (...args: unknown[]) => mockUpdateChain(...args),
    delete: (...args: unknown[]) => mockDeleteChain(...args),
  },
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
    user: {
      id: "user-1",
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Test Member",
      clerkUserId: "clerk-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

/**
 * Builds a thenable fluent Drizzle select chain resolving to `data`.
 */
function buildSelectChain(data: unknown) {
  const handler: ProxyHandler<object> = {
    get(_target, prop) {
      if (prop === "then") {
        return (resolve: (v: unknown) => void) => resolve(data);
      }
      return () => new Proxy({}, handler);
    },
  };
  return new Proxy({}, handler);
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

    let selectCallCount = 0;
    mockSelectChain.mockImplementation(() => {
      selectCallCount++;
      if (selectCallCount === 1) {
        // Assignment rows join
        return buildSelectChain([
          {
            assignmentId: "assign-1",
            shelterId: "shelter-1",
            isOwner: true,
            status: "confirmed",
            shelterYear: new Date().getFullYear(),
            shelterId2: "shelter-1",
            shelterName: "My RV",
            shelterType: "rv",
            maxOccupants: 2,
            rvLengthFt: 30,
            rvAmperage: 50,
            shelterLengthFt: null,
            shelterWidthFt: null,
            shelterHeightFt: null,
            needsPower: true,
            needsPumping: true,
            shelterDescription: null,
          },
        ]);
      }
      if (selectCallCount === 2) {
        // All shelters
        return buildSelectChain([
          {
            id: "shelter-1",
            name: "My RV",
            shelterType: "rv",
            maxOccupants: 2,
            ownerUserId: "user-1",
          },
        ]);
      }
      // Occupant counts
      return buildSelectChain([{ shelterId: "shelter-1", cnt: 1 }]);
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

    // findFirst returns existing shelter
    mockFindFirstShelter.mockResolvedValue({ id: "existing-shelter" });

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

    // No existing shelter
    mockFindFirstShelter.mockResolvedValueOnce(null);
    // Profile lookup for notification
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    // Insert shelter
    const shelterReturningMock = vi.fn().mockResolvedValue([{ id: "new-shelter" }]);
    const shelterValuesMock = vi.fn(() => ({ returning: shelterReturningMock }));

    // Insert assignment (no returning needed)
    const assignmentValuesMock = vi.fn().mockResolvedValue(undefined);

    let insertCallCount = 0;
    mockInsertChain.mockImplementation(() => {
      insertCallCount++;
      if (insertCallCount === 1) {
        return { values: shelterValuesMock };
      }
      return { values: assignmentValuesMock };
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
    mockFindFirstShelter.mockResolvedValue(null);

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
    mockFindFirstShelter.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "other-user",
      shelterType: "tent",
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

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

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
    mockFindFirstShelter.mockResolvedValue(null);

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(404);
  });

  it("returns 403 if not the owner", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "other-user",
      shelterType: "tent",
      rvAmperage: null,
      name: "Other Tent",
    });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(403);
  });

  it("deletes shelter successfully", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
      rvAmperage: null,
      name: "My Tent",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    mockDeleteChain.mockReturnValue({ where: whereMock });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-0000-0000-000000000001" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });
});
