import type { NextRequest } from "next/server";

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
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for Drizzle query chains
    chain.then = (resolve: (v: unknown[]) => unknown, reject: (e: unknown) => unknown) =>
      resolveNext().then(resolve, reject);

    return chain;
  }

  return {
    dbAdmin: {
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
    mockShiftFindFirst.mockResolvedValue({ id: "shift-1", shiftDate: "2026-08-30", maxSlots: 4, isPublished: true });
    mockSignupFindFirst.mockResolvedValue(null);
    mockInsertValues.mockResolvedValue([]);
    selectResults.push([{ cnt: 0 }]);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-08-01T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("signs up an active member for a published future shift", async () => {
    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        shiftId: "shift-1",
        userId: "member-1",
        signedUpByUserId: "member-1",
        status: "signed_up",
        orgId: "org-1",
      }),
    );
  });

  it("rejects unpublished shifts instead of creating hidden member signups", async () => {
    mockShiftFindFirst.mockResolvedValue({ id: "shift-1", shiftDate: "2026-08-30", maxSlots: 4, isPublished: false });

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Shift not found" });
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(selectResults).toHaveLength(1);
  });

  it("rejects shifts before today's Los Angeles date", async () => {
    mockCampYearsFindFirst.mockResolvedValue({ arrivalDate: "2026-07-01", departureDate: "2026-08-31" });
    mockShiftFindFirst.mockResolvedValue({ id: "shift-1", shiftDate: "2026-07-31", maxSlots: 4, isPublished: true });

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "This shift has already started" });
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(selectResults).toHaveLength(1);
  });

  it("allows a shift on the current Los Angeles date before UTC midnight", async () => {
    vi.setSystemTime(new Date("2026-08-01T06:30:00Z")); // 2026-07-31 23:30 in America/Los_Angeles.
    mockCampYearsFindFirst.mockResolvedValue({ arrivalDate: "2026-07-01", departureDate: "2026-08-31" });
    mockShiftFindFirst.mockResolvedValue({ id: "shift-1", shiftDate: "2026-07-31", maxSlots: 4, isPublished: true });

    const res = await POST(makeRequest("POST", "/api/member/shifts", { shiftId: "shift-1" }));

    expect(res.status).toBe(201);
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ shiftId: "shift-1" }));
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
