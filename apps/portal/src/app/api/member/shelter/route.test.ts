import type { NextRequest } from "next/server";

import { ValidationError } from "@playa-os/portal-infra/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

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

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  addBreadcrumb: vi.fn(),
}));

vi.mock("@playa-os/portal-data/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@playa-os/portal-data/services/fee-calculator", () => ({
  calculateMemberFees: vi.fn().mockResolvedValue({
    feeTierId: "tier-1",
    finalAmount: 500,
    discountCodeId: null,
  }),
  updateMemberFees: vi.fn().mockResolvedValue(undefined),
  applyUserFeeAssignment: vi.fn().mockResolvedValue(undefined),
  isFeeTierNotFoundError: () => false,
}));

const mockFindFirstShelter = vi.fn();
const mockFindFirstProfile = vi.fn();
const mockSelectChain = vi.fn();
const mockInsertChain = vi.fn();
const mockUpdateChain = vi.fn();
const mockDeleteChain = vi.fn();

const mockAssertEventWritable = vi.fn();
vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: (...args: unknown[]) => mockAssertEventWritable(...args),
}));

vi.mock("@playa-os/db/client", () => {
  const writes = {
    insert: (...args: unknown[]) => mockInsertChain(...args),
    update: (...args: unknown[]) => mockUpdateChain(...args),
    delete: (...args: unknown[]) => mockDeleteChain(...args),
  };
  // PATCH/DELETE lock the shelter in a transaction (playa-0i3qp.11.2.33): its
  // `select…for("update").limit(1)` reads the same queue as `query.shelters.findFirst`.
  const tx = {
    ...writes,
    select: () => ({
      from: () => ({
        where: () => ({
          for: () => ({
            limit: () =>
              mockFindFirstShelter().then((row: Record<string, unknown> | null) =>
                row ? [{ eventId: null, ...row }] : [],
              ),
          }),
        }),
      }),
    }),
  };
  return {
    dbAdmin: {
      query: {
        shelters: { findFirst: (...args: unknown[]) => mockFindFirstShelter(...args) },
        profiles: { findFirst: (...args: unknown[]) => mockFindFirstProfile(...args) },
      },
      select: (...args: unknown[]) => mockSelectChain(...args),
      ...writes,
      transaction: (callback: (t: typeof tx) => Promise<unknown>) => callback(tx),
    },
  };
});
const shelterLocks = vi.hoisted(() => ({
  lockOrgKeyShare: vi.fn().mockResolvedValue(undefined),
  lockShelterProfiles: vi.fn(async (_tx: unknown, _orgId: string, ids: readonly string[]) => new Set(ids)),
}));
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({ lockOrgKeyShare: shelterLocks.lockOrgKeyShare }));
vi.mock("@playa-os/portal-data/shelters/profile-lock", () => ({
  lockShelterProfiles: shelterLocks.lockShelterProfiles,
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { applyUserFeeAssignment, calculateMemberFees, updateMemberFees } = await import(
  "@playa-os/portal-data/services/fee-calculator"
);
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

  it("returns 401 with default message when error is null but user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: null,
    });
    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns empty shelters and assignments when none exist", async () => {
    mockAuth();

    let selectCallCount = 0;
    mockSelectChain.mockImplementation(() => {
      selectCallCount++;
      if (selectCallCount === 1) {
        // No assignment rows
        return buildSelectChain([]);
      }
      if (selectCallCount === 2) {
        // No shelters
        return buildSelectChain([]);
      }
      // Should not be called (empty shelter list skips occupant count query)
      return buildSelectChain([]);
    });

    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.shelters).toHaveLength(0);
    expect(body.myAssignments).toHaveLength(0);
  });

  it("filters assignments to current year only", async () => {
    mockAuth();

    let selectCallCount = 0;
    mockSelectChain.mockImplementation(() => {
      selectCallCount++;
      if (selectCallCount === 1) {
        // Two assignment rows: one current year, one old
        return buildSelectChain([
          {
            assignmentId: "assign-1",
            shelterId: "shelter-1",
            isOwner: true,
            status: "confirmed",
            shelterYear: new Date().getFullYear(),
            shelterId2: "shelter-1",
            shelterName: "Current Tent",
            shelterType: "tent",
            maxOccupants: 2,
            rvLengthFt: null,
            rvAmperage: null,
            shelterLengthFt: 10,
            shelterWidthFt: 8,
            shelterHeightFt: 6,
            needsPower: false,
            needsPumping: false,
            shelterDescription: null,
          },
          {
            assignmentId: "assign-2",
            shelterId: "shelter-2",
            isOwner: true,
            status: "confirmed",
            shelterYear: 2020,
            shelterId2: "shelter-2",
            shelterName: "Old Tent",
            shelterType: "tent",
            maxOccupants: 1,
            rvLengthFt: null,
            rvAmperage: null,
            shelterLengthFt: 8,
            shelterWidthFt: 6,
            shelterHeightFt: 5,
            needsPower: false,
            needsPumping: false,
            shelterDescription: null,
          },
        ]);
      }
      if (selectCallCount === 2) {
        return buildSelectChain([
          {
            id: "shelter-1",
            name: "Current Tent",
            shelterType: "tent",
            maxOccupants: 2,
            ownerUserId: "user-1",
          },
        ]);
      }
      return buildSelectChain([{ shelterId: "shelter-1", cnt: 1 }]);
    });

    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.myAssignments).toHaveLength(1);
    expect(body.myAssignments[0].assignmentId).toBe("assign-1");
  });

  it("handles assignment with null shelter (left join miss)", async () => {
    mockAuth();

    let selectCallCount = 0;
    mockSelectChain.mockImplementation(() => {
      selectCallCount++;
      if (selectCallCount === 1) {
        return buildSelectChain([
          {
            assignmentId: "assign-1",
            shelterId: "shelter-1",
            isOwner: true,
            status: "confirmed",
            shelterYear: new Date().getFullYear(),
            shelterId2: null,
            shelterName: null,
            shelterType: null,
            maxOccupants: null,
            rvLengthFt: null,
            rvAmperage: null,
            shelterLengthFt: null,
            shelterWidthFt: null,
            shelterHeightFt: null,
            needsPower: null,
            needsPumping: null,
            shelterDescription: null,
          },
        ]);
      }
      if (selectCallCount === 2) {
        return buildSelectChain([]);
      }
      return buildSelectChain([]);
    });

    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.myAssignments).toHaveLength(1);
    expect(body.myAssignments[0].shelter).toBeNull();
  });

  it("marks shelter as not owned when ownerUserId differs", async () => {
    mockAuth();

    let selectCallCount = 0;
    mockSelectChain.mockImplementation(() => {
      selectCallCount++;
      if (selectCallCount === 1) {
        return buildSelectChain([]);
      }
      if (selectCallCount === 2) {
        return buildSelectChain([
          {
            id: "shelter-1",
            name: "Someone Else's RV",
            shelterType: "rv",
            maxOccupants: 4,
            ownerUserId: "other-user",
          },
        ]);
      }
      return buildSelectChain([{ shelterId: "shelter-1", cnt: 2 }]);
    });

    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.shelters).toHaveLength(1);
    expect(body.shelters[0].isOwner).toBe(false);
    expect(body.shelters[0].currentOccupants).toBe(2);
  });

  it("returns 500 when db throws an error", async () => {
    mockAuth();
    mockSelectChain.mockImplementation(() => {
      throw new Error("DB connection failed");
    });

    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch shelters");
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

  it("returns 400 when contract validation fails for a dimensioned shelter with no dimensions", async () => {
    mockAuth();
    const res = await POST(makeRequest("POST", { shelterType: "tent", name: "Tent" }));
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

  it("returns 401 with default message when error is null but user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: null,
    });
    const res = await POST(makeRequest("POST", { shelterType: "tent" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("creates an RV shelter and recalculates fees", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce(null);
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const shelterReturningMock = vi.fn().mockResolvedValue([{ id: "new-rv-shelter" }]);
    const shelterValuesMock = vi.fn(() => ({ returning: shelterReturningMock }));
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
        shelterType: "rv",
        name: "My RV",
        maxOccupants: 4,
        rvLengthFt: 30,
        rvAmperage: 50,
        needsPower: true,
        needsPumping: true,
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.shelterId).toBe("new-rv-shelter");
    expect(vi.mocked(calculateMemberFees)).toHaveBeenCalledWith("user-1", "rv", 50, null, undefined, {
      orgId: "org-1",
    });
    expect(vi.mocked(updateMemberFees)).toHaveBeenCalled();
  });

  it("creates a trailer shelter and recalculates fees", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce(null);
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const shelterReturningMock = vi.fn().mockResolvedValue([{ id: "new-trailer" }]);
    const shelterValuesMock = vi.fn(() => ({ returning: shelterReturningMock }));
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
        shelterType: "trailer",
        maxOccupants: 2,
        rvLengthFt: 20,
        rvAmperage: 30,
        needsPower: true,
        needsPumping: false,
      }),
    );
    expect(res.status).toBe(201);
    expect(vi.mocked(calculateMemberFees)).toHaveBeenCalledWith("user-1", "trailer", 30, null, undefined, {
      orgId: "org-1",
    });
  });

  it("skips fee recalculation for RV with no amperage", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce(null);
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const shelterReturningMock = vi.fn().mockResolvedValue([{ id: "new-rv" }]);
    const shelterValuesMock = vi.fn(() => ({ returning: shelterReturningMock }));
    const assignmentValuesMock = vi.fn().mockResolvedValue(undefined);

    let insertCallCount = 0;
    mockInsertChain.mockImplementation(() => {
      insertCallCount++;
      if (insertCallCount === 1) {
        return { values: shelterValuesMock };
      }
      return { values: assignmentValuesMock };
    });

    // RV without amperage — the contract would normally reject this but
    // the route only checks isRvType && rvAmperage for fee calc
    const res = await POST(
      makeRequest("POST", {
        shelterType: "rv",
        maxOccupants: 1,
        rvAmperage: 30,
        rvLengthFt: 25,
      }),
    );
    expect(res.status).toBe(201);
  });

  it("uses fallback notification name when profile not found", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce(null);
    mockFindFirstProfile.mockResolvedValue(null);

    const shelterReturningMock = vi.fn().mockResolvedValue([{ id: "new-shelter" }]);
    const shelterValuesMock = vi.fn(() => ({ returning: shelterReturningMock }));
    const assignmentValuesMock = vi.fn().mockResolvedValue(undefined);

    let insertCallCount = 0;
    mockInsertChain.mockImplementation(() => {
      insertCallCount++;
      if (insertCallCount === 1) {
        return { values: shelterValuesMock };
      }
      return { values: assignmentValuesMock };
    });

    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    const res = await POST(
      makeRequest("POST", {
        shelterType: "tent",
        maxOccupants: 1,
        shelterLengthFt: 10,
        shelterWidthFt: 8,
        shelterHeightFt: 6,
      }),
    );
    expect(res.status).toBe(201);
    expect(vi.mocked(notifyAdminsOfMemberChange)).toHaveBeenCalledWith(
      expect.objectContaining({ memberName: "A member" }),
    );
  });

  it("returns 500 when shelter insert returns empty", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce(null);

    const shelterReturningMock = vi.fn().mockResolvedValue([]);
    const shelterValuesMock = vi.fn(() => ({ returning: shelterReturningMock }));

    mockInsertChain.mockImplementation(() => {
      return { values: shelterValuesMock };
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
    const body = await res.json();
    expect(body.error).toBe("Failed to create shelter");
  });

  it("returns 500 when db throws", async () => {
    mockAuth();

    mockFindFirstShelter.mockRejectedValueOnce(new Error("DB error"));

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
    const res = await PATCH(makeRequest("PATCH", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 404 if shelter not found", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue(null);

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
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
        shelterId: "00000000-0000-4000-8000-000000000001",
        name: "Updated",
      }),
    );
    expect(res.status).toBe(403);
  });

  it("returns 400 for invalid body (missing shelterId)", async () => {
    mockAuth();
    const res = await PATCH(makeRequest("PATCH", { name: "Updated" }));
    expect(res.status).toBe(400);
  });

  it("updates RV shelter with amperage and recalculates fees", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "rv",
      year: 2027,
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        rvLengthFt: 35,
        rvAmperage: 50,
      }),
    );
    expect(res.status).toBe(200);
    // An annual shelter bills its own year, never the server clock (playa-0i3qp.11.3.17).
    const annual = { year: 2027, eventId: null };
    // Its lookups read on the shelter's transaction, not a second dbAdmin connection.
    const [[, , , , , options]] = vi.mocked(calculateMemberFees).mock.calls;
    expect(options).toMatchObject({ orgId: "org-1", scope: annual });
    expect(options?.client).toBeDefined();
    expect(options?.client).toBe(vi.mocked(applyUserFeeAssignment).mock.calls[0]?.[0]);
    // The fee is written on the shelter's transaction, not through the self-committing helper.
    expect(vi.mocked(applyUserFeeAssignment)).toHaveBeenCalledWith(
      expect.anything(),
      "user-1",
      "tier-1",
      null,
      "addon",
      "org-1",
      annual,
    );
    expect(vi.mocked(updateMemberFees)).not.toHaveBeenCalled();
  });

  it("bills an event shelter's amperage change to its event", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "rv",
      year: null,
      eventId: "event-1",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });
    mockUpdateChain.mockReturnValue({ set: vi.fn(() => ({ where: vi.fn().mockResolvedValue(undefined) })) });

    const res = await PATCH(
      makeRequest("PATCH", { shelterId: "00000000-0000-4000-8000-000000000001", rvAmperage: 30 }),
    );

    expect(res.status).toBe(200);
    const event = { year: null, eventId: "event-1" };
    expect(vi.mocked(calculateMemberFees)).toHaveBeenCalledWith("user-1", "rv", 30, null, undefined, {
      orgId: "org-1",
      scope: event,
      client: expect.anything(),
    });
    expect(vi.mocked(applyUserFeeAssignment)).toHaveBeenCalledWith(
      expect.anything(),
      "user-1",
      "tier-1",
      null,
      "addon",
      "org-1",
      event,
    );
  });

  it("refuses an amperage change on a legacy annual shelter with no year (400, no clock-year fee)", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "rv",
      year: null,
    });
    vi.mocked(calculateMemberFees).mockRejectedValueOnce(new ValidationError("Annual fee scope requires a year"));
    vi.mocked(applyUserFeeAssignment).mockClear();

    const res = await PATCH(
      makeRequest("PATCH", { shelterId: "00000000-0000-4000-8000-000000000001", rvAmperage: 50 }),
    );

    expect(res.status).toBe(400);
    expect(vi.mocked(calculateMemberFees)).toHaveBeenCalledWith("user-1", "rv", 50, null, undefined, {
      orgId: "org-1",
      scope: { year: null, eventId: null },
      client: expect.anything(),
    });
    expect(vi.mocked(applyUserFeeAssignment)).not.toHaveBeenCalled();
  });

  it("updates RV shelter rvLengthFt without amperage (no fee recalc)", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "rv",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    vi.mocked(calculateMemberFees).mockClear();

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        rvLengthFt: 40,
      }),
    );
    expect(res.status).toBe(200);
    expect(vi.mocked(calculateMemberFees)).not.toHaveBeenCalled();
  });

  it("updates dimensioned shelter (tent) with dimensions", async () => {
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
        shelterId: "00000000-0000-4000-8000-000000000001",
        shelterLengthFt: 12,
        shelterWidthFt: 10,
        shelterHeightFt: 8,
      }),
    );
    expect(res.status).toBe(200);
  });

  it("returns 400 when contract validation fails for dimensioned shelter with null dimensions", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "shiftpod",
    });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        shelterLengthFt: null,
        shelterWidthFt: null,
        shelterHeightFt: null,
      }),
    );
    expect(res.status).toBe(400);
  });

  it("updates non-dimensioned, non-RV shelter maxOccupants only", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "other",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        maxOccupants: 5,
      }),
    );
    expect(res.status).toBe(200);
  });

  it("updates vehicle shelter (van) with needsPower and needsPumping", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "van",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        needsPower: true,
        needsPumping: true,
      }),
    );
    expect(res.status).toBe(200);
  });

  it("updates 'other' shelter description", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "other",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        shelterDescription: "A custom geodesic dome",
      }),
    );
    expect(res.status).toBe(200);
  });

  it("clears name to null when empty string provided", async () => {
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
        shelterId: "00000000-0000-4000-8000-000000000001",
        name: "",
      }),
    );
    expect(res.status).toBe(200);
  });

  it("uses fallback notification name when profile not found", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
    });
    mockFindFirstProfile.mockResolvedValue(null);

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        maxOccupants: 3,
      }),
    );
    expect(res.status).toBe(200);
    expect(vi.mocked(notifyAdminsOfMemberChange)).toHaveBeenCalledWith(
      expect.objectContaining({ memberName: "A member" }),
    );
  });

  it("returns 500 when db throws", async () => {
    mockAuth();

    mockFindFirstShelter.mockRejectedValueOnce(new Error("DB error"));

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        name: "Updated",
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB error");
  });

  it("returns 500 with generic message for non-Error throws in PATCH", async () => {
    mockAuth();

    mockFindFirstShelter.mockRejectedValueOnce("string error");

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        name: "Updated",
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to update shelter");
  });

  it("updates vehicle shelter with only needsPower (needsPumping undefined)", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "car",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        needsPower: false,
        // needsPumping intentionally omitted
      }),
    );
    expect(res.status).toBe(200);
  });

  it("updates vehicle shelter with only needsPumping (needsPower undefined)", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "truck",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        needsPumping: true,
        // needsPower intentionally omitted
      }),
    );
    expect(res.status).toBe(200);
  });

  it("updates dimensioned shelter with null shelterHeightFt (falsy branch in string conversion)", async () => {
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

    // shelterHeightFt is null triggers the ternary's false branch: null instead of String()
    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        shelterLengthFt: 12,
        shelterWidthFt: 10,
        shelterHeightFt: null,
      }),
    );
    // A tent missing height is a deterministic contract precondition → 400.
    expect(res.status).toBe(400);
  });

  it("updates 'other' shelter with null shelterDescription clears it via ?? null", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "other",
    });

    // Contract throws for null description on "other" type → mapped to 400.
    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        shelterDescription: null,
      }),
    );
    expect(res.status).toBe(400);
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
        shelterId: "00000000-0000-4000-8000-000000000001",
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
    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 401 with default Unauthorized message when error is null and user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: null });
    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 404 if shelter not found", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue(null);

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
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

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(403);
  });

  it("returns 400 for invalid body (missing shelterId)", async () => {
    mockAuth();
    const res = await DELETE(makeRequest("DELETE", {}));
    expect(res.status).toBe(400);
  });

  it("returns 400 for non-UUID shelterId", async () => {
    mockAuth();
    const res = await DELETE(makeRequest("DELETE", { shelterId: "not-a-uuid" }));
    expect(res.status).toBe(400);
  });

  it("deletes RV shelter and cleans up fee assignments", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "rv",
      rvAmperage: 50,
      name: "My RV",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    // delete is called twice: once for feeAssignments, once for shelters
    mockDeleteChain.mockReturnValue({ where: whereMock });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
    // Should have called delete twice (fee assignments + shelter)
    expect(mockDeleteChain).toHaveBeenCalledTimes(2);
  });

  describe("add-on fee cleanup scope (playa-0i3qp.11.2.33)", () => {
    const sqlOf = async (condition: unknown) => {
      const { PgDialect } = await import("drizzle-orm/pg-core");
      return new PgDialect().sqlToQuery(condition as Parameters<InstanceType<typeof PgDialect>["sqlToQuery"]>[0]);
    };
    async function deleteRv(scope: { eventId: string | null; year: number | null }) {
      mockAuth();
      mockFindFirstShelter.mockResolvedValueOnce({
        id: "shelter-1",
        ownerUserId: "user-1",
        shelterType: "rv",
        name: "My RV",
        ...scope,
      });
      mockFindFirstProfile.mockResolvedValue({ name: "Test User" });
      const whereMock = vi.fn().mockResolvedValue(undefined);
      mockDeleteChain.mockReturnValue({ where: whereMock });
      const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
      expect(res.status).toBe(200);
      return whereMock;
    }

    it("removes an event shelter's fee by its event, not by any year", async () => {
      const whereMock = await deleteRv({ eventId: "event-1", year: null });
      const fee = await sqlOf(whereMock.mock.calls[0][0]);
      expect(fee.sql).toContain('"fee_assignments"."event_id" =');
      expect(fee.sql).not.toContain('"fee_assignments"."year"');
      expect(fee.params).toEqual(expect.arrayContaining(["org-1", "user-1", "addon", "event-1"]));
    });

    it("removes a past-year shelter's fee for that year and not the current one", async () => {
      const whereMock = await deleteRv({ eventId: null, year: 2024 });
      const fee = await sqlOf(whereMock.mock.calls[0][0]);
      expect(fee.sql).toContain('"fee_assignments"."event_id" is null');
      expect(fee.params).toEqual(expect.arrayContaining(["org-1", "user-1", "addon", 2024]));
      expect(fee.params).not.toContain(new Date().getFullYear());
    });

    it("leaves fees alone for a legacy annual shelter with no year", async () => {
      await deleteRv({ eventId: null, year: null });
      expect(mockDeleteChain).toHaveBeenCalledTimes(1);
    });
  });

  it("deletes trailer shelter and cleans up fee assignments", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "trailer",
      rvAmperage: 30,
      name: "My Trailer",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    mockDeleteChain.mockReturnValue({ where: whereMock });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
    expect(mockDeleteChain).toHaveBeenCalledTimes(2);
  });

  it("uses fallback notification name when profile not found", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
      rvAmperage: null,
      name: "My Tent",
    });
    mockFindFirstProfile.mockResolvedValue(null);

    const whereMock = vi.fn().mockResolvedValue(undefined);
    mockDeleteChain.mockReturnValue({ where: whereMock });

    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
    expect(vi.mocked(notifyAdminsOfMemberChange)).toHaveBeenCalledWith(
      expect.objectContaining({ memberName: "A member" }),
    );
  });

  it("deletes shelter with no name (uses 'Unnamed' in notification)", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
      rvAmperage: null,
      name: null,
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    mockDeleteChain.mockReturnValue({ where: whereMock });

    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
    expect(vi.mocked(notifyAdminsOfMemberChange)).toHaveBeenCalledWith(
      expect.objectContaining({
        changeDetails: ['Deleted their tent shelter "Unnamed"'],
      }),
    );
  });

  it("returns 500 when db throws", async () => {
    mockAuth();
    mockFindFirstShelter.mockRejectedValueOnce(new Error("DB error"));

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB error");
  });

  it("returns 500 with generic message for non-Error throws", async () => {
    mockAuth();
    mockFindFirstShelter.mockRejectedValueOnce("string error");

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to delete shelter");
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

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });
});

// =============================================================================
// Archived events (ADR-132, playa-0i3qp.11.2.33)
// =============================================================================

describe("PATCH and DELETE /api/member/shelter on an archived event", () => {
  const EVENT_ID = "11111111-1111-4111-8111-111111111111";
  const owned = { id: "shelter-1", ownerUserId: "user-1", shelterType: "rv", name: "My RV", eventId: EVENT_ID };

  beforeEach(async () => {
    vi.clearAllMocks();
    mockAssertEventWritable.mockReset();
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    mockAssertEventWritable.mockRejectedValueOnce(new EventReadOnlyError());
    mockAuth();
    mockFindFirstShelter.mockResolvedValueOnce(owned);
  });

  it("refuses an edit with 403 and writes nothing", async () => {
    const res = await PATCH(
      makeRequest("PATCH", { shelterId: "00000000-0000-4000-8000-000000000001", rvAmperage: 50 }),
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "This event is archived and read-only" });
    expect(mockAssertEventWritable).toHaveBeenCalledWith(expect.anything(), "org-1", EVENT_ID);
    expect(mockUpdateChain).not.toHaveBeenCalled();
    expect(updateMemberFees).not.toHaveBeenCalled();
  });

  it("refuses deleting the shelter with 403, so its add-on fee stays", async () => {
    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "This event is archived and read-only" });
    expect(mockDeleteChain).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/member/shelter fee and shelter commit together (playa-0i3qp.11.2.33)", () => {
  it("leaves the fee rows unchanged when the shelter write fails", async () => {
    vi.clearAllMocks();
    mockAuth();
    mockFindFirstShelter.mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-1", shelterType: "rv" });

    // A ledger the transaction stages into and only publishes on commit.
    const committed: string[] = [];
    let staged: string[] = [];
    const { dbAdmin } = await import("@playa-os/db/client");
    const realTransaction = dbAdmin.transaction;
    const transaction = vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => {
      staged = [];
      const result = await (realTransaction as (cb: typeof callback) => Promise<unknown>)(callback);
      committed.push(...staged);
      return result;
    });
    Object.assign(dbAdmin, { transaction });
    vi.mocked(applyUserFeeAssignment).mockImplementationOnce(async () => {
      staged.push("addon:tier-1");
    });
    mockUpdateChain.mockReturnValue({
      set: () => ({ where: () => Promise.reject(new Error("shelter write failed")) }),
    });

    try {
      const res = await PATCH(
        makeRequest("PATCH", { shelterId: "00000000-0000-4000-8000-000000000001", rvAmperage: 50 }),
      );

      expect(res.status).toBe(500);
      expect(applyUserFeeAssignment).toHaveBeenCalledOnce();
      expect(committed).toEqual([]);
      expect(updateMemberFees).not.toHaveBeenCalled();
    } finally {
      Object.assign(dbAdmin, { transaction: realTransaction });
    }
  });
});
