import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

const mockFrom = vi.fn();
vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiSuccess: vi.fn((data: unknown, status = 200) => Response.json({ success: true, data }, { status })),
  apiError: vi.fn((message: string, status = 400) => Response.json({ success: false, error: message }, { status })),
}));

import { getAuthenticatedUser } from "@/lib/api/auth";

function mockAuth(overrides?: { user?: unknown; error?: string | null }) {
  const user = overrides?.user ?? { id: "user-1" };
  (getAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    user,
    supabase: { from: mockFrom },
    error: overrides?.error ?? null,
  });
}

function jsonRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/member/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("GET /api/member/events", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when unauthenticated", async () => {
    (getAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: null,
      supabase: null,
      error: "Unauthorized",
    });

    const { GET } = await import("./route");
    const res = await GET(new NextRequest("http://localhost/api/member/events"));
    expect(res.status).toBe(401);
  });

  it("returns 500 when database query fails", async () => {
    mockAuth();
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({ data: null, error: { message: "DB error" } }),
        }),
      }),
    }));

    const { GET } = await import("./route");
    const res = await GET(new NextRequest("http://localhost/api/member/events"));
    expect(res.status).toBe(500);
  });

  it("returns events with RSVPs", async () => {
    mockAuth();
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      const chain = {
        select: () => chain,
        eq: () => chain,
        data: null as Record<string, unknown>[] | null,
        error: null,
      };

      if (idx === 0) {
        // events
        chain.data = [
          {
            id: "evt-1",
            name: "Camp 2026",
            start_date: "2026-06-01",
            end_date: "2026-06-07",
            location: "Desert",
            description: "Fun",
            max_attendees: 50,
          },
        ];
      } else if (idx === 1) {
        // rsvps
        chain.data = [
          {
            id: "rsvp-1",
            event_id: "evt-1",
            status: "confirmed",
            nights_attending: ["fri", "sat"],
            is_day_trip_only: false,
            dietary_restrictions: null,
            notes: null,
          },
        ];
      }

      return chain;
    });

    const { GET } = await import("./route");
    const res = await GET(new NextRequest("http://localhost/api/member/events"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.events).toHaveLength(1);
    expect(json.data.events[0].rsvp).toBeTruthy();
    expect(json.data.events[0].rsvp.status).toBe("confirmed");
  });
});

describe("POST /api/member/events/rsvp", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 400 for invalid body", async () => {
    mockAuth();

    const { POST } = await import("./rsvp/route");
    const res = await POST(jsonRequest({ eventId: "not-a-uuid" }));
    expect(res.status).toBe(400);
  });

  it("creates a new RSVP", async () => {
    mockAuth();
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        // check existing — none found (also fetches status)
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => ({ data: null, error: null }),
              }),
            }),
          }),
        };
      }
      if (idx === 1) {
        // event capacity
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => ({ data: { max_attendees: null }, error: null }),
            }),
          }),
        };
      }
      if (idx === 2) {
        // confirmed count
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ count: 0, error: null }),
            }),
          }),
        };
      }
      // insert new
      return {
        insert: () => ({
          select: () => ({
            single: () => ({
              data: { id: "rsvp-new" },
              error: null,
            }),
          }),
        }),
      };
    });

    const { POST } = await import("./rsvp/route");
    const res = await POST(
      jsonRequest({
        eventId: "11111111-1111-4111-8111-111111111111",
        nightsAttending: ["fri", "sat"],
      }),
    );
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.data.id).toBe("rsvp-new");
    expect(json.data.updated).toBe(false);
  });

  it("updates an existing RSVP", async () => {
    mockAuth();
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        // check existing — found (also fetches status for transition check)
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => ({
                  data: { id: "rsvp-existing", status: "confirmed" },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (idx === 1) {
        // event capacity
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => ({ data: { max_attendees: null }, error: null }),
            }),
          }),
        };
      }
      if (idx === 2) {
        // confirmed count
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ count: 5, error: null }),
            }),
          }),
        };
      }
      // update existing
      return {
        update: () => ({
          eq: () => ({ error: null }),
        }),
      };
    });

    const { POST } = await import("./rsvp/route");
    const res = await POST(
      jsonRequest({
        eventId: "11111111-1111-4111-8111-111111111111",
        nightsAttending: ["fri"],
        isDayTripOnly: false,
      }),
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.id).toBe("rsvp-existing");
    expect(json.data.updated).toBe(true);
  });
});

describe("DELETE /api/member/events/rsvp/:id", () => {
  beforeEach(() => vi.clearAllMocks());

  it("cancels an RSVP", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      update: () => ({
        eq: () => ({
          eq: () => ({ error: null }),
        }),
      }),
    });

    const { DELETE } = await import("./rsvp/[id]/route");
    const req = new NextRequest("http://localhost/api/member/events/rsvp/rsvp-1", {
      method: "DELETE",
    });
    const res = await DELETE(req, {
      params: Promise.resolve({ id: "rsvp-1" }),
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.cancelled).toBe(true);
  });
});

describe("GET /api/member/events – branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 with 'Unauthorized' when user is null and the error is empty (line 14 || 'Unauthorized' branch)", async () => {
    (getAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: null,
      supabase: null,
      error: null,
    });

    const { GET } = await import("./route");
    const res = await GET(new NextRequest("http://localhost/api/member/events"));
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toBe("Unauthorized");
  });

  it("returns 500 when rsvpsRes fails but eventsRes succeeds (line 26 if branch)", async () => {
    mockAuth();
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      const chain = { select: () => chain, eq: () => chain, data: null as unknown, error: null as unknown };
      if (idx === 0) {
        // events — success
        chain.data = [
          {
            id: "evt-1",
            name: "Test",
            start_date: "2026-06-01",
            end_date: "2026-06-07",
            location: "X",
            description: "D",
            max_attendees: 100,
          },
        ];
        chain.error = null;
      } else {
        // rsvps — error
        chain.data = null;
        chain.error = { message: "rsvps DB error" };
      }
      return chain;
    });

    const { GET } = await import("./route");
    const res = await GET(new NextRequest("http://localhost/api/member/events"));
    expect(res.status).toBe(500);
  });

  it("returns events with null rsvp when no RSVP matches the event (line 40 ternary null branch)", async () => {
    mockAuth();
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      const chain = { select: () => chain, eq: () => chain, data: null as unknown, error: null };
      if (idx === 0) {
        // events — event with id not matching any rsvp
        chain.data = [
          {
            id: "evt-no-rsvp",
            name: "Camp",
            start_date: "2026-06-01",
            end_date: "2026-06-07",
            location: "X",
            description: "D",
            max_attendees: 50,
          },
        ];
      } else {
        // rsvps — empty (no rsvp for this event)
        chain.data = [];
      }
      return chain;
    });

    const { GET } = await import("./route");
    const res = await GET(new NextRequest("http://localhost/api/member/events"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.events[0].rsvp).toBeNull();
  });

  it("uses empty array fallback when eventsRes.data is null (line 30 ?? branch)", async () => {
    mockAuth();
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      const chain = { select: () => chain, eq: () => chain, data: null as unknown, error: null };
      if (idx === 1) {
        // rsvpsRes.data is populated; eventsRes.data stays null → ?? [] fires on line 30
        chain.data = [];
      }
      return chain;
    });

    const { GET } = await import("./route");
    const res = await GET(new NextRequest("http://localhost/api/member/events"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.events).toEqual([]);
  });

  it("uses empty array fallback when rsvpsRes.data is null (line 28 ?? branch)", async () => {
    mockAuth();
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      const chain = { select: () => chain, eq: () => chain, data: null as unknown, error: null };
      if (idx === 0) {
        chain.data = [
          {
            id: "evt-1",
            name: "Camp",
            start_date: "2026-06-01",
            end_date: "2026-06-07",
            location: "X",
            description: "D",
            max_attendees: 50,
          },
        ];
      } else {
        chain.data = null; // rsvpsRes.data is null — triggers the ?? [] fallback
      }
      return chain;
    });

    const { GET } = await import("./route");
    const res = await GET(new NextRequest("http://localhost/api/member/events"));
    expect(res.status).toBe(200);
  });
});

describe("POST /api/member/events/rsvp – branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when unauthenticated (line 27 if true branch)", async () => {
    (getAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue({ user: null, supabase: null, error: null });
    const { POST } = await import("./rsvp/route");
    const res = await POST(jsonRequest({ eventId: "11111111-1111-4111-8111-111111111111" }));
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toBe("Unauthorized");
  });

  it("returns 500 when capacity check queries fail (line 69 if branch)", async () => {
    mockAuth();
    // Fail at the existing-RSVP query (first query) to trigger the error path
    let _callIndex = 0;
    mockFrom.mockImplementation(() => {
      _callIndex++;
      return {
        select: () => ({
          eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: { message: "DB error" } }) }) }),
        }),
      };
    });
    const { POST } = await import("./rsvp/route");
    const res = await POST(
      jsonRequest({
        eventId: "11111111-1111-4111-8111-111111111111",
        nightsAttending: ["fri"],
      }),
    );
    expect(res.status).toBe(500);
  });

  it("returns 404 when event is not found (line 80 if branch)", async () => {
    mockAuth();
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const i = idx++;
      if (i === 0) {
        // existing RSVP — none
        return { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) }) };
      }
      if (i === 1) {
        // event — not found
        return { select: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) };
      }
      // count
      return { select: () => ({ eq: () => ({ eq: () => ({ count: 0, error: null }) }) }) };
    });
    const { POST } = await import("./rsvp/route");
    const res = await POST(jsonRequest({ eventId: "11111111-1111-4111-8111-111111111111" }));
    expect(res.status).toBe(404);
  });

  it("returns 500 when RSVP insert fails (line 111 if branch)", async () => {
    mockAuth();
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const i = idx++;
      if (i === 0) {
        return { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) }) };
      }
      if (i === 1) {
        return {
          select: () => ({ eq: () => ({ maybeSingle: () => ({ data: { max_attendees: null }, error: null }) }) }),
        };
      }
      if (i === 2) {
        return { select: () => ({ eq: () => ({ eq: () => ({ count: 0, error: null }) }) }) };
      }
      // insert fails
      return {
        insert: () => ({ select: () => ({ single: () => ({ data: null, error: { message: "insert error" } }) }) }),
      };
    });
    const { POST } = await import("./rsvp/route");
    const res = await POST(jsonRequest({ eventId: "11111111-1111-4111-8111-111111111111", nightsAttending: ["fri"] }));
    expect(res.status).toBe(500);
  });

  it("returns 500 when RSVP update fails (line 98 if updateError branch)", async () => {
    mockAuth();
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const i = idx++;
      if (i === 0) {
        // existing RSVP found
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ maybeSingle: () => ({ data: { id: "rsvp-1", status: "confirmed" }, error: null }) }),
            }),
          }),
        };
      }
      if (i === 1) {
        return {
          select: () => ({ eq: () => ({ maybeSingle: () => ({ data: { max_attendees: null }, error: null }) }) }),
        };
      }
      if (i === 2) {
        return { select: () => ({ eq: () => ({ eq: () => ({ count: 5, error: null }) }) }) };
      }
      // update — fails
      return { update: () => ({ eq: () => ({ error: { message: "update failed" } }) }) };
    });
    const { POST } = await import("./rsvp/route");
    const res = await POST(jsonRequest({ eventId: "11111111-1111-4111-8111-111111111111" }));
    expect(res.status).toBe(500);
  });

  it("includes dietaryRestrictions in rsvpData when provided (line 45 binary-expr left branch)", async () => {
    mockAuth();
    let idx = 0;
    const insertSpy = vi.fn().mockReturnValue({
      select: () => ({ single: () => ({ data: { id: "rsvp-new" }, error: null }) }),
    });
    mockFrom.mockImplementation(() => {
      const i = idx++;
      if (i === 0)
        return { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) }) };
      if (i === 1)
        return {
          select: () => ({ eq: () => ({ maybeSingle: () => ({ data: { max_attendees: null }, error: null }) }) }),
        };
      if (i === 2) return { select: () => ({ eq: () => ({ eq: () => ({ count: 0, error: null }) }) }) };
      return { insert: insertSpy };
    });
    const { POST } = await import("./rsvp/route");
    const res = await POST(
      jsonRequest({
        eventId: "11111111-1111-4111-8111-111111111111",
        dietaryRestrictions: "vegan",
        notes: "No dairy",
      }),
    );
    expect(res.status).toBe(201);
    // dietaryRestrictions and notes were provided (truthy) → ?? null not evaluated
    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ dietary_restrictions: "vegan", notes: "No dairy" }),
    );
  });
});
