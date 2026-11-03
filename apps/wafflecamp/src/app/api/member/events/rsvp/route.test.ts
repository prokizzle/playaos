import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockGetAuthenticatedUser = vi.fn();

vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: (...args: unknown[]) => mockGetAuthenticatedUser(...args),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), { status, headers: { "Content-Type": "application/json" } }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }),
}));

vi.mock("@/lib/contracts/summer-camp", () => ({
  assertValidRsvpTransition: vi.fn(),
  assertEventHasCapacity: vi.fn(),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

const { POST } = await import("./route");

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/events/rsvp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

const validBody = {
  eventId: "00000000-0000-4000-8000-000000000001",
  nightsAttending: ["2026-08-28"],
  isDayTripOnly: false,
};

/** Builds a supabase mock. Calls to from() are tracked by call order:
 *  1 = existing RSVP (maybeSingle), 2 = event (maybeSingle), 3 = count (thenable), 4+ = update/insert */
function buildSupabase({
  existingData = null as { id: string; status: string } | null,
  existingError = null as unknown,
  eventData = { max_attendees: 10 } as { max_attendees: number | null } | null,
  eventError = null as unknown,
  confirmedCount = 2 as number | null,
  countError = null as unknown,
  updateError = null as unknown,
  insertData = { id: "new-rsvp-id" } as { id: string } | null,
  insertError = null as unknown,
} = {}) {
  let callN = 0;
  return {
    from: vi.fn(() => {
      callN++;
      if (callN === 1) {
        // summer_camp_rsvps — existing RSVP query
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: existingData, error: existingError }),
        };
      }
      if (callN === 2) {
        // summer_camp_events — event capacity query
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: eventData, error: eventError }),
        };
      }
      if (callN === 3) {
        // summer_camp_rsvps — confirmed count (awaited directly, thenable)
        const result = { data: null, count: confirmedCount, error: countError };
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          // biome-ignore lint/suspicious/noThenProperty: Supabase builder is thenable — mock must match
          then: (r: (v: typeof result) => void) => Promise.resolve(result).then(r),
        };
      }
      if (callN === 4 && existingData !== null) {
        // update existing RSVP (awaited directly on eq chain)
        const result = { error: updateError };
        return {
          update: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnValue({
            // biome-ignore lint/suspicious/noThenProperty: Supabase builder is thenable — mock must match
            then: (r: (v: typeof result) => void) => Promise.resolve(result).then(r),
          }),
        };
      }
      // insert new RSVP (callN === 4 when no existing, callN >= 5 when existing → update used call 4)
      return {
        insert: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: insertData, error: insertError }),
      };
    }),
  };
}

function mockAuth(supabase: ReturnType<typeof buildSupabase> | null = buildSupabase()) {
  mockGetAuthenticatedUser.mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    supabase,
    error: null,
  });
}

describe("POST /api/member/events/rsvp", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    mockGetAuthenticatedUser.mockResolvedValue({ user: null, error: "Unauthorized" });
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(401);
  });

  it("returns 400 when eventId is not a valid UUID", async () => {
    mockAuth();
    const res = await POST(makeRequest({ ...validBody, eventId: "not-a-uuid" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Invalid event ID");
  });

  // --- Branch coverage: line 69 `if (existingResult.error || ...)` true branch ---
  it("returns 500 when the existing RSVP query fails (line 69 if true branch)", async () => {
    mockAuth(buildSupabase({ existingError: new Error("DB error") }));
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Failed to check event capacity");
  });

  // --- Branch coverage: line 70 `eventResult.error ?? countResult.error` middle branch ---
  it("returns 500 when the event query fails (line 70 middle ?? branch)", async () => {
    mockAuth(buildSupabase({ eventError: new Error("event fetch failed") }));
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(500);
  });

  // --- Branch coverage: line 70 countResult.error right branch ---
  it("returns 500 when the count query fails (line 70 right ?? branch)", async () => {
    mockAuth(buildSupabase({ countError: new Error("count failed") }));
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(500);
  });

  it("returns 404 when event is not found", async () => {
    mockAuth(buildSupabase({ eventData: null }));
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toContain("Event not found");
  });

  // --- Branch coverage: line 89 `confirmedCount ?? 0` right side (null count) ---
  it("treats confirmedCount as 0 when count is null (line 89 ?? branch)", async () => {
    const { assertEventHasCapacity } = await import("@/lib/contracts/summer-camp");
    mockAuth(buildSupabase({ confirmedCount: null }));
    const res = await POST(makeRequest(validBody));
    // assertEventHasCapacity was called with 0 (not null) because of ?? 0
    expect(vi.mocked(assertEventHasCapacity)).toHaveBeenCalledWith(0, expect.anything());
    expect(res.status).toBe(201);
  });

  // --- Branch coverage: line 92 `instanceof Error ? message : "Contract violation"` true branch ---
  it("returns 409 with error message when contract throws an Error instance (line 92 true branch)", async () => {
    const { assertValidRsvpTransition } = await import("@/lib/contracts/summer-camp");
    vi.mocked(assertValidRsvpTransition).mockImplementationOnce(() => {
      throw new Error("Invalid RSVP transition");
    });
    mockAuth(buildSupabase());
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("Invalid RSVP transition");
  });

  // --- Branch coverage: line 92 `instanceof Error ? message : "Contract violation"` false branch ---
  it("returns 409 'Contract violation' when contract throws a non-Error (line 92 false branch)", async () => {
    const { assertValidRsvpTransition } = await import("@/lib/contracts/summer-camp");
    vi.mocked(assertValidRsvpTransition).mockImplementationOnce(() => {
      // biome-ignore lint/suspicious/noExplicitAny: intentional non-Error throw for branch coverage
      throw "plain string" as any;
    });
    mockAuth(buildSupabase());
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("Contract violation");
  });

  it("updates existing RSVP and returns 200", async () => {
    mockAuth(buildSupabase({ existingData: { id: "rsvp-1", status: "confirmed" } }));
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe("rsvp-1");
    expect(body.updated).toBe(true);
  });

  it("returns 500 when update fails", async () => {
    mockAuth(
      buildSupabase({ existingData: { id: "rsvp-1", status: "confirmed" }, updateError: new Error("update err") }),
    );
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Failed to update RSVP");
  });

  it("inserts new RSVP and returns 201", async () => {
    mockAuth(buildSupabase());
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("new-rsvp-id");
    expect(body.updated).toBe(false);
  });

  it("returns 500 when insert fails", async () => {
    mockAuth(buildSupabase({ insertError: new Error("insert err"), insertData: null }));
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Failed to create RSVP");
  });
});
