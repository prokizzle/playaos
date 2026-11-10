import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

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

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

const mockGetProfileById = vi.fn();
vi.mock("@/lib/queries", () => ({
  getProfileById: (...args: unknown[]) => mockGetProfileById(...args),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET, POST, DELETE } = await import("./route");

const TODAY = "2024-08-20";

function makeGetRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/member/shifts");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new Request(url.toString(), {
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/shifts", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function makeDeleteRequest(signupId?: string): NextRequest {
  const url = new URL("http://localhost/api/member/shifts");
  if (signupId) url.searchParams.set("signupId", signupId);
  return new Request(url.toString(), {
    method: "DELETE",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const mockShift = {
  id: "shift-1",
  shift_date: TODAY,
  start_time: "09:00",
  end_time: "13:00",
  max_slots: 4,
  shift_type: { id: "st-1", name: "Gate", description: "Gate duty" },
  shift_signups: [{ count: 1 }],
};

// Rows can carry a null max_slots; the route falls back to 2.
type MockShiftRow = Omit<typeof mockShift, "max_slots"> & { max_slots: number | null };

const mockSignup = {
  id: "signup-1",
  status: "signed_up",
  shift: {
    id: "shift-1",
    shift_date: TODAY,
    start_time: "09:00",
    end_time: "13:00",
    max_slots: 4,
    shift_type: { id: "st-1", name: "Gate", description: "Gate duty" },
  },
};

// Build a from() dispatch for the available shifts (GET default) path
function makeAvailableShiftsFrom({
  profileData = { id: "user-1", status: "active" },
  campYear = null as { arrival_date: string; departure_date: string } | null,
  shifts = [mockShift] as MockShiftRow[],
  shiftsError = null as { message: string } | null,
  userSignups = [] as { shift_id: string }[],
  userSignupsError = null as { message: string } | null,
  campYearError = null as { message: string } | null,
} = {}) {
  mockGetProfileById.mockResolvedValue({ data: profileData, error: null });

  return vi.fn((table: string) => {
    if (table === "member_camp_years") {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () => ({ data: campYear, error: campYearError }),
            }),
          }),
        }),
      };
    }
    if (table === "shifts") {
      return {
        select: () => ({
          gte: () => ({
            order: () => ({
              order: () => ({ data: shifts, error: shiftsError }),
            }),
          }),
        }),
      };
    }
    if (table === "shift_signups") {
      return {
        select: () => ({
          eq: () => ({ data: userSignups, error: userSignupsError }),
        }),
      };
    }
    return {};
  });
}

// Build a from() dispatch for the my-shifts GET path
function makeMyShiftsFrom({
  profileData = { id: "user-1", status: "active" },
  campYear = null as { arrival_date: string; departure_date: string } | null,
  signups = [mockSignup] as { id: string; status: string; shift: Record<string, unknown> | null }[],
  signupsError = null as { message: string } | null,
} = {}) {
  mockGetProfileById.mockResolvedValue({ data: profileData, error: null });

  return vi.fn((table: string) => {
    if (table === "member_camp_years") {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () => ({ data: campYear }),
            }),
          }),
        }),
      };
    }
    if (table === "shift_signups") {
      return {
        select: () => ({
          eq: () => ({
            gte: () => ({
              order: () => ({ data: signups, error: signupsError }),
            }),
          }),
        }),
      };
    }
    return {};
  });
}

function mockAuth(fromFn: ReturnType<typeof vi.fn>) {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: { id: "user-1" } as never,
    supabase: { from: fromFn } as never,
    error: null,
  });
}

// ─── GET ────────────────────────────────────────────────────────────────────

describe("GET /api/member/shifts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Missing authorization header" });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("returns 404 when profile not found", async () => {
    mockGetProfileById.mockResolvedValue({ data: null, error: null });
    mockAuth(
      vi.fn((table: string) => {
        if (table === "member_camp_years") {
          return { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null }) }) }) }) };
        }
        return {};
      }),
    );
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "Profile not found" });
  });

  it("fails rather than reporting no signups when the signup lookup fails", async () => {
    mockAuth(makeAvailableShiftsFrom({ userSignupsError: { message: "signup read failed" } }));
    const response = await GET(makeGetRequest());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Failed to fetch shifts" });
  });

  it("fails rather than treating unavailable annual travel as unrestricted eligibility", async () => {
    mockAuth(makeAvailableShiftsFrom({ campYearError: { message: "annual read failed" } }));
    const response = await GET(makeGetRequest());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Failed to fetch shifts" });
  });

  it("reports a failed profile lookup as a server error rather than a missing member", async () => {
    mockAuth(makeAvailableShiftsFrom());
    mockGetProfileById.mockResolvedValueOnce({ data: null, error: { message: "profile read failed" } });
    const response = await GET(makeGetRequest());
    expect(response.status).toBe(500);
  });

  it("preserves an assigned shift whose optional type is missing", async () => {
    mockAuth(makeMyShiftsFrom({ signups: [{ ...mockSignup, shift: { ...mockSignup.shift, shift_type: null } }] }));
    const response = await GET(makeGetRequest({ type: "my-shifts" }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.shifts[0]).toMatchObject({ id: "shift-1", signupId: "signup-1", type: null });
  });

  it("returns available shifts on success (default type)", async () => {
    mockAuth(makeAvailableShiftsFrom());
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.shifts).toHaveLength(1);
    expect(body.shifts[0].id).toBe("shift-1");
    expect(body.shifts[0].isFull).toBe(false); // 1/4 slots used
    expect(body.shifts[0].isSignedUp).toBe(false);
    expect(body.shifts[0].isEligible).toBe(true); // active with no date range
    expect(body.profile.status).toBe("active");
  });

  it("marks shift as isEligible=false when profile status is not active", async () => {
    mockAuth(makeAvailableShiftsFrom({ profileData: { id: "user-1", status: "pending" } }));
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.shifts[0].isEligible).toBe(false);
  });

  it("marks shift as isEligible=false when shift_date is outside arrival/departure range", async () => {
    mockAuth(
      makeAvailableShiftsFrom({
        campYear: { arrival_date: "2024-09-01", departure_date: "2024-09-07" },
        shifts: [{ ...mockShift, shift_date: TODAY }], // TODAY is 2024-08-20, before arrival
      }),
    );
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.shifts[0].isEligible).toBe(false);
  });

  it("marks shift as isEligible=true when shift_date is within arrival/departure range", async () => {
    mockAuth(
      makeAvailableShiftsFrom({
        campYear: { arrival_date: "2024-08-18", departure_date: "2024-08-25" },
        shifts: [{ ...mockShift, shift_date: TODAY }], // TODAY is within range
      }),
    );
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.shifts[0].isEligible).toBe(true);
  });

  it("marks shift as isFull when currentSignups >= maxSlots", async () => {
    mockAuth(makeAvailableShiftsFrom({ shifts: [{ ...mockShift, max_slots: 1, shift_signups: [{ count: 1 }] }] }));
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.shifts[0].isFull).toBe(true);
  });

  it("uses default maxSlots of 2 when max_slots is null", async () => {
    mockAuth(makeAvailableShiftsFrom({ shifts: [{ ...mockShift, max_slots: null, shift_signups: [{ count: 3 }] }] }));
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.shifts[0].maxSlots).toBe(2);
    expect(body.shifts[0].isFull).toBe(true); // 3 >= 2
  });

  it("marks shift as isSignedUp=true when user has signed up", async () => {
    mockAuth(makeAvailableShiftsFrom({ userSignups: [{ shift_id: "shift-1" }] }));
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.shifts[0].isSignedUp).toBe(true);
  });

  it("returns null shift type when shift_type is null", async () => {
    mockAuth(makeAvailableShiftsFrom({ shifts: [{ ...mockShift, shift_type: null as never }] }));
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.shifts[0].type).toBeNull();
  });

  it("returns 500 when shifts query throws (catch block)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: {
        from: () => {
          throw new Error("DB unavailable");
        },
      } as never,
      error: null,
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to fetch shifts" });
  });

  it("covers || 0 fallback when shift_signups count is 0 (line 141)", async () => {
    mockAuth(makeAvailableShiftsFrom({ shifts: [{ ...mockShift, max_slots: 4, shift_signups: [{ count: 0 }] }] }));
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.shifts[0].isFull).toBe(false); // 0 || 0 = 0 < 4
  });

  it("returns 500 when shiftsError is set (throw shiftsError path)", async () => {
    mockAuth(makeAvailableShiftsFrom({ shiftsError: { message: "query failed" } }));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
  });

  // My-shifts path
  it("returns my-shifts list when type=my-shifts", async () => {
    mockAuth(makeMyShiftsFrom());
    const res = await GET(makeGetRequest({ type: "my-shifts" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.shifts).toHaveLength(1);
    expect(body.shifts[0].signupId).toBe("signup-1");
    expect(body.shifts[0].signupStatus).toBe("signed_up");
    expect(body.shifts[0].date).toBe(TODAY);
  });

  it("filters out signups where shift is null in my-shifts path", async () => {
    mockAuth(makeMyShiftsFrom({ signups: [{ id: "signup-2", status: "signed_up", shift: null } as never] }));
    const res = await GET(makeGetRequest({ type: "my-shifts" }));
    const body = await res.json();
    expect(body.shifts).toHaveLength(0);
  });

  it("returns 500 when signupsError is set in my-shifts path", async () => {
    mockAuth(makeMyShiftsFrom({ signupsError: { message: "db error" } }));
    const res = await GET(makeGetRequest({ type: "my-shifts" }));
    expect(res.status).toBe(500);
  });

  it("covers signups || [] fallback when query returns null data in my-shifts path (line 81)", async () => {
    mockAuth(makeMyShiftsFrom({ signups: null as never }));
    const res = await GET(makeGetRequest({ type: "my-shifts" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.shifts).toEqual([]);
  });

  it("covers userSignups || [] fallback when shift_signups query returns null (line 137)", async () => {
    mockAuth(makeAvailableShiftsFrom({ userSignups: null as never }));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.shifts[0].isSignedUp).toBe(false);
  });

  it("covers shifts || [] fallback when shifts query returns null data (line 140)", async () => {
    mockAuth(makeAvailableShiftsFrom({ shifts: null as never }));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.shifts).toEqual([]);
  });
});

// ─── POST ───────────────────────────────────────────────────────────────────

const mockShiftForPost = {
  id: "shift-1",
  shift_date: TODAY,
  max_slots: 4,
  shift_signups: [{ count: 1 }],
};

function makePostFrom({
  profileData = { id: "user-1", status: "active" },
  campYear = null as { arrival_date: string; departure_date: string } | null,
  shift = mockShiftForPost as typeof mockShiftForPost | null,
  existingSignup = null as { id: string } | null,
  insertError = null as { message: string } | null,
} = {}) {
  mockGetProfileById.mockResolvedValue({ data: profileData, error: null });

  return vi.fn((table: string) => {
    if (table === "member_camp_years") {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () => ({ data: campYear }),
            }),
          }),
        }),
      };
    }
    if (table === "shifts") {
      return {
        select: () => ({
          eq: () => ({
            single: () => ({ data: shift, error: null }),
          }),
        }),
      };
    }
    if (table === "shift_signups") {
      // First call: check existing signup (.select().eq().eq().single())
      // Second call: insert
      let _callCount = 0;
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              single: () => {
                _callCount++;
                return { data: existingSignup, error: null };
              },
            }),
          }),
        }),
        insert: () => ({ error: insertError }),
      };
    }
    return {};
  });
}

describe("POST /api/member/shifts", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Missing authorization header" });
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(401);
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid schema (empty shiftId)", async () => {
    mockGetProfileById.mockResolvedValue({ data: null, error: null });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: { from: vi.fn() } as never,
      error: null,
    });
    const res = await POST(makePostRequest({ shiftId: "" }));
    expect(res.status).toBe(400);
  });

  it("returns 404 when profile not found", async () => {
    mockGetProfileById.mockResolvedValue({ data: null, error: null });
    mockAuth(
      vi.fn((table: string) => {
        if (table === "member_camp_years") {
          return { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null }) }) }) }) };
        }
        return {};
      }),
    );
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(404);
  });

  it("returns 403 when member is not active", async () => {
    mockAuth(makePostFrom({ profileData: { id: "user-1", status: "pending" } }));
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({ error: "Only active members can sign up for shifts" });
  });

  it("returns 404 when shift not found", async () => {
    mockAuth(makePostFrom({ shift: null }));
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "Shift not found" });
  });

  it("returns 409 when shift is full", async () => {
    mockAuth(makePostFrom({ shift: { ...mockShiftForPost, max_slots: 1, shift_signups: [{ count: 1 }] } }));
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: "Shift is full" });
  });

  it("returns 400 when shift is outside attendance dates", async () => {
    mockAuth(
      makePostFrom({
        campYear: { arrival_date: "2024-09-01", departure_date: "2024-09-07" },
        shift: { ...mockShiftForPost, shift_date: TODAY }, // TODAY (Aug 20) is before Sep 1
      }),
    );
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "Shift is outside your attendance dates" });
  });

  it("returns 409 when already signed up", async () => {
    mockAuth(makePostFrom({ existingSignup: { id: "existing-signup" } }));
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: "Already signed up for this shift" });
  });

  it("returns 201 on successful signup", async () => {
    mockAuth(makePostFrom());
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({ success: true });
  });

  it("returns 500 when insertError is set (throw insertError path)", async () => {
    mockAuth(makePostFrom({ insertError: { message: "constraint violation" } }));
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(500);
  });

  it("uses default maxSlots of 2 in POST when max_slots is null (line 253 ?? branch)", async () => {
    // count=1 < maxSlots=2 → not full → proceeds to successful signup
    mockAuth(makePostFrom({ shift: { ...mockShiftForPost, max_slots: null as never, shift_signups: [{ count: 1 }] } }));
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(201);
  });

  it("covers || 0 fallback when shift count is 0 in POST (line 252)", async () => {
    // count=0 → 0 || 0 = 0 < maxSlots=4 → not full → successful signup
    mockAuth(makePostFrom({ shift: { ...mockShiftForPost, max_slots: 4, shift_signups: [{ count: 0 }] } }));
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(201);
  });

  it("returns 400 when shift is after departure date (line 264 || right arm)", async () => {
    // shiftDate > departure → second OR arm fires
    mockAuth(
      makePostFrom({
        campYear: { arrival_date: "2024-07-01", departure_date: "2024-07-15" },
        shift: { ...mockShiftForPost, shift_date: "2024-08-20" }, // after departure
      }),
    );
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "Shift is outside your attendance dates" });
  });

  it("returns 201 when campYear is set and shift date is within attendance range (line 264 false branch)", async () => {
    // Both conditions false → if block skipped → signup proceeds
    mockAuth(
      makePostFrom({
        campYear: { arrival_date: "2024-08-18", departure_date: "2024-08-25" },
        shift: { ...mockShiftForPost, shift_date: "2024-08-20" }, // within range
      }),
    );
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(201);
  });

  it("returns 500 when unexpected error thrown (catch block)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: {
        from: () => {
          throw new Error("DB unavailable");
        },
      } as never,
      error: null,
    });
    const res = await POST(makePostRequest({ shiftId: "shift-1" }));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to sign up for shift" });
  });
});

// ─── DELETE ─────────────────────────────────────────────────────────────────

function makeDeleteFrom({
  signup = { id: "signup-1", user_id: "user-1" } as { id: string; user_id: string } | null,
  deleteError = null as { message: string } | null,
} = {}) {
  return vi.fn((table: string) => {
    if (table === "shift_signups") {
      return {
        select: () => ({
          eq: () => ({
            single: () => ({ data: signup, error: null }),
          }),
        }),
        delete: () => ({
          eq: () => ({ error: deleteError }),
        }),
      };
    }
    return {};
  });
}

describe("DELETE /api/member/shifts", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Missing authorization header" });
    const res = await DELETE(makeDeleteRequest("signup-1"));
    expect(res.status).toBe(401);
  });

  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await DELETE(makeDeleteRequest("signup-1"));
    expect(res.status).toBe(401);
  });

  it("returns 400 when signupId is missing", async () => {
    mockAuth(makeDeleteFrom());
    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "signupId is required" });
  });

  it("returns 404 when signup not found", async () => {
    mockAuth(makeDeleteFrom({ signup: null }));
    const res = await DELETE(makeDeleteRequest("signup-1"));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "Signup not found" });
  });

  it("returns 404 when signup belongs to different user", async () => {
    mockAuth(makeDeleteFrom({ signup: { id: "signup-1", user_id: "other-user" } }));
    const res = await DELETE(makeDeleteRequest("signup-1"));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "Signup not found" });
  });

  it("returns 200 on successful delete", async () => {
    mockAuth(makeDeleteFrom());
    const res = await DELETE(makeDeleteRequest("signup-1"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ success: true });
  });

  it("returns 500 when deleteError is set (throw deleteError path)", async () => {
    mockAuth(makeDeleteFrom({ deleteError: { message: "db error" } }));
    const res = await DELETE(makeDeleteRequest("signup-1"));
    expect(res.status).toBe(500);
  });

  it("returns 500 when unexpected error thrown (catch block)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: {
        from: () => {
          throw new Error("DB unavailable");
        },
      } as never,
      error: null,
    });
    const res = await DELETE(makeDeleteRequest("signup-1"));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to cancel shift signup" });
  });
});
