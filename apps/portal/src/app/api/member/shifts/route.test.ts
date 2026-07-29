import type { NextRequest } from "next/server";

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetAuthenticatedUser,
  mockGetActiveYear,
  mockProfilesFindFirst,
  mockCampYearsFindFirst,
  mockShiftFindFirst,
  mockSignupFindFirst,
  mockSignupFindMany,
  mockInsertValues,
  mockSignUpMemberForShift,
  mockDeleteWhere,
  selectResults,
} = vi.hoisted(() => ({
  mockGetAuthenticatedUser: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockProfilesFindFirst: vi.fn(),
  mockCampYearsFindFirst: vi.fn(),
  mockShiftFindFirst: vi.fn(),
  mockSignupFindFirst: vi.fn(),
  mockSignupFindMany: vi.fn(),
  mockInsertValues: vi.fn(),
  mockSignUpMemberForShift: vi.fn(),
  mockDeleteWhere: vi.fn(),
  selectResults: [] as unknown[][],
}));

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: (...args: unknown[]) => mockGetAuthenticatedUser(...args),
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

vi.mock("@playa-os/portal-data/shifts/signup-guards", () => ({
  signUpMemberForShift: (...args: unknown[]) => mockSignUpMemberForShift(...args),
  isEligibleForShiftDate: (d: string, a: string | null, dep: string | null) => {
    if (!a && !dep) return true;
    const date = new Date(d);
    if (a && date < new Date(a)) return false;
    if (dep && date > new Date(dep)) return false;
    return true;
  },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: (...args: unknown[]) => mockGetActiveYear(...args),
}));

vi.mock("@playa-os/db/client", () => {
  function makeSelectChain() {
    const chain: Record<string, unknown> = {};
    const resolveNext = () => Promise.resolve(selectResults.shift() ?? []);

    chain.from = vi.fn(() => chain);
    chain.leftJoin = vi.fn(() => chain);
    chain.where = vi.fn(() => chain);
    chain.orderBy = vi.fn(() => chain);
    chain.groupBy = vi.fn(() => chain);
    chain.for = vi.fn(() => chain);
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for Drizzle query chains
    chain.then = (resolve: (v: unknown[]) => unknown, reject: (e: unknown) => unknown) =>
      resolveNext().then(resolve, reject);

    return chain;
  }

  const dbLike = {
    select: vi.fn(() => makeSelectChain()),
    insert: vi.fn(() => ({ values: (...args: unknown[]) => mockInsertValues(...args) })),
    delete: vi.fn(() => ({ where: (...args: unknown[]) => mockDeleteWhere(...args) })),
    query: {
      profiles: { findFirst: (...args: unknown[]) => mockProfilesFindFirst(...args) },
      memberCampYears: { findFirst: (...args: unknown[]) => mockCampYearsFindFirst(...args) },
      shifts: { findFirst: (...args: unknown[]) => mockShiftFindFirst(...args) },
      shiftSignups: {
        findFirst: (...args: unknown[]) => mockSignupFindFirst(...args),
        findMany: (...args: unknown[]) => mockSignupFindMany(...args),
      },
    },
  };

  return {
    dbAdmin: {
      ...dbLike,
      // POST runs its capacity check + insert inside a FOR UPDATE transaction;
      // the tx exposes the same select/insert/query surface as dbAdmin.
      transaction: async (fn: (tx: typeof dbLike) => unknown) => fn(dbLike),
    },
  };
});

const { DELETE, GET, POST } = await import("./route");

function makeRequest(method: string, path = "/api/member/shifts", body?: Record<string, unknown>): NextRequest {
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: body ? JSON.stringify(body) : undefined,
  }) as unknown as NextRequest;
}

function mockMemberAuth() {
  mockGetAuthenticatedUser.mockResolvedValue({
    user: {
      id: "member-1",
      orgId: "org-1",
      role: "member",
      email: "member@example.com",
    },
    error: null,
  });
}

function setDefaultMemberContext() {
  mockGetActiveYear.mockResolvedValue({ year: 2026, orgId: "org-1", status: "active" });
  mockProfilesFindFirst.mockResolvedValue({ id: "member-1", status: "active" });
  mockCampYearsFindFirst.mockResolvedValue({ arrivalDate: "2026-08-25", departureDate: "2026-09-05" });
}

describe("GET /api/member/shifts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectResults.length = 0;
    mockMemberAuth();
    setDefaultMemberContext();
    mockSignupFindMany.mockResolvedValue([{ shiftId: "shift-signed" }]);
  });

  it("returns 401 when unauthenticated", async () => {
    mockGetAuthenticatedUser.mockResolvedValue({ user: null, error: "Invalid or expired token", status: 401 });

    const res = await GET(makeRequest("GET"));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Invalid or expired token" });
  });

  it("marks available shifts with capacity, signup, and attendance eligibility", async () => {
    selectResults.push(
      [
        {
          id: "shift-signed",
          shiftDate: "2026-08-30",
          startTime: "09:00",
          endTime: "12:00",
          maxSlots: 2,
          shiftTypeId: "type-1",
          shiftTypeName: "Kitchen",
          shiftTypeDescription: "Breakfast prep",
        },
        {
          id: "shift-outside-window",
          shiftDate: "2026-09-06",
          startTime: "13:00",
          endTime: "15:00",
          maxSlots: null,
          shiftTypeId: null,
          shiftTypeName: null,
          shiftTypeDescription: null,
        },
      ],
      [{ shiftId: "shift-signed", cnt: 2 }],
    );

    const res = await GET(makeRequest("GET", "/api/member/shifts?date=2026-08-30"));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.profile).toEqual({
      arrivalDate: "2026-08-25",
      departureDate: "2026-09-05",
      status: "active",
    });
    expect(body.shifts).toEqual([
      expect.objectContaining({
        id: "shift-signed",
        currentSignups: 2,
        maxSlots: 2,
        isFull: true,
        isSignedUp: true,
        isEligible: true,
        type: { id: "type-1", name: "Kitchen", description: "Breakfast prep" },
      }),
      expect.objectContaining({
        id: "shift-outside-window",
        currentSignups: 0,
        maxSlots: null,
        isFull: false,
        isSignedUp: false,
        isEligible: false,
        type: null,
      }),
    ]);
  });
});

describe("POST /api/member/shifts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectResults.length = 0;
    mockMemberAuth();
    setDefaultMemberContext();
    mockSignUpMemberForShift.mockResolvedValue(undefined);
  });

  // The guard sequence lives in packages/portal-data/src/shifts/signup-guards.test.ts.
  // This route is an HTTP adapter, so what it owns is the identity it passes down and
  // the status code each typed error maps to — codes this endpoint returned before the
  // logic was extracted, and which external callers depend on.
  it("signs up an active member and returns 201", async () => {
    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true });
    expect(mockSignUpMemberForShift).toHaveBeenCalledWith({
      orgId: "org-1",
      targetProfileId: "member-1",
      actorProfileId: "member-1",
      shiftId: "shift-1",
    });
  });

  it("returns 404 when the shift is missing or unpublished", async () => {
    mockSignUpMemberForShift.mockRejectedValue(new NotFoundError("Shift"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(404);
  });

  it("returns 403 for an inactive member", async () => {
    // Historically 403, not 400 — an inactive member is a permission failure, not a
    // malformed request. External callers distinguish these.
    mockSignUpMemberForShift.mockRejectedValue(new ForbiddenError("Only active members can sign up for shifts"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(403);
  });

  it("returns 409 for a duplicate signup", async () => {
    mockSignUpMemberForShift.mockRejectedValue(new ConflictError("Already signed up for this shift"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(409);
  });

  it("returns 409 when the shift is full", async () => {
    mockSignUpMemberForShift.mockRejectedValue(new ConflictError("This shift is full"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(409);
  });

  it("returns 400 when the shift has already started", async () => {
    mockSignUpMemberForShift.mockRejectedValue(new ValidationError("This shift has already started"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when the shift is outside the member's attendance dates", async () => {
    mockSignUpMemberForShift.mockRejectedValue(
      new ValidationError("This shift is outside the member's attendance dates"),
    );

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(400);
  });

  it("returns 422 when there is no active camp year", async () => {
    // Distinct from the other ValidationErrors, which are 400.
    mockSignUpMemberForShift.mockRejectedValue(new ValidationError("No active camp year"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(422);
  });

  it("returns 500 for an unexpected error", async () => {
    mockSignUpMemberForShift.mockRejectedValue(new Error("boom"));

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));
    expect(res.status).toBe(500);
  });
});

describe("DELETE /api/member/shifts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMemberAuth();
    mockDeleteWhere.mockResolvedValue([]);
  });

  it("refuses to cancel another member's signup", async () => {
    mockSignupFindFirst.mockResolvedValue({ id: "signup-1", userId: "other-member" });

    const res = await DELETE(makeRequest("DELETE", "/api/member/shifts?signupId=signup-1"));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Signup not found" });
    expect(mockDeleteWhere).not.toHaveBeenCalled();
  });

  it("cancels the authenticated member's signup", async () => {
    mockSignupFindFirst.mockResolvedValue({ id: "signup-1", userId: "member-1" });

    const res = await DELETE(makeRequest("DELETE", "/api/member/shifts?signupId=signup-1"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
  });
});
