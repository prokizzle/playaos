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

function jsonRequest(body: unknown): Request {
  return new Request("http://localhost/api/member/events", {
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
    const res = await GET(new Request("http://localhost/api/member/events"));
    expect(res.status).toBe(401);
  });

  it("returns events with RSVPs and tasks", async () => {
    mockAuth();
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      const chain = {
        select: () => chain,
        eq: () => chain,
        data: null,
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
      } else if (idx === 2) {
        // tasks
        chain.data = [
          {
            id: "task-1",
            event_id: "evt-1",
            title: "Setup tents",
            description: "Put up tents",
            category: "setup",
            max_signups: 5,
            required_skills: null,
            estimated_hours: 2,
          },
        ];
      } else if (idx === 3) {
        // signups
        chain.data = [{ id: "signup-1", task_id: "task-1" }];
      }

      return chain;
    });

    const { GET } = await import("./route");
    const res = await GET(new Request("http://localhost/api/member/events"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.events).toHaveLength(1);
    expect(json.data.events[0].rsvp).toBeTruthy();
    expect(json.data.events[0].rsvp.status).toBe("confirmed");
    expect(json.data.tasks).toHaveLength(1);
    expect(json.data.tasks[0].isSignedUp).toBe(true);
    expect(json.data.tasks[0].signupId).toBe("signup-1");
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
        // check existing — none found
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
        eventId: "11111111-1111-1111-1111-111111111111",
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
        // check existing — found
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => ({
                  data: { id: "rsvp-existing" },
                  error: null,
                }),
              }),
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
        eventId: "11111111-1111-1111-1111-111111111111",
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
    const req = new Request("http://localhost/api/member/events/rsvp/rsvp-1", {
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

describe("POST /api/member/events/task-signup", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 400 for invalid task ID", async () => {
    mockAuth();

    const { POST } = await import("./task-signup/route");
    const res = await POST(jsonRequest({ taskId: "bad" }));
    expect(res.status).toBe(400);
  });

  it("returns 409 when task is full", async () => {
    mockAuth();
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        // task with max_signups reached
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  max_signups: 2,
                  signups: [{ count: 2 }],
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return { insert: () => ({ select: () => ({ single: () => ({ data: null, error: null }) }) }) };
    });

    const { POST } = await import("./task-signup/route");
    const res = await POST(jsonRequest({ taskId: "11111111-1111-1111-1111-111111111111" }));
    expect(res.status).toBe(409);
  });

  it("creates a task signup", async () => {
    mockAuth();
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        // task with space available
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  max_signups: 5,
                  signups: [{ count: 1 }],
                },
                error: null,
              }),
            }),
          }),
        };
      }
      // insert signup
      return {
        insert: () => ({
          select: () => ({
            single: () => ({
              data: { id: "signup-new" },
              error: null,
            }),
          }),
        }),
      };
    });

    const { POST } = await import("./task-signup/route");
    const res = await POST(jsonRequest({ taskId: "11111111-1111-1111-1111-111111111111" }));
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.data.id).toBe("signup-new");
  });

  it("returns 409 for duplicate signup", async () => {
    mockAuth();
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: { max_signups: null, signups: [{ count: 0 }] },
                error: null,
              }),
            }),
          }),
        };
      }
      // insert returns unique violation
      return {
        insert: () => ({
          select: () => ({
            single: () => ({
              data: null,
              error: { code: "23505", message: "duplicate" },
            }),
          }),
        }),
      };
    });

    const { POST } = await import("./task-signup/route");
    const res = await POST(jsonRequest({ taskId: "11111111-1111-1111-1111-111111111111" }));
    expect(res.status).toBe(409);
  });
});

describe("DELETE /api/member/events/task-signup/:id", () => {
  beforeEach(() => vi.clearAllMocks());

  it("cancels a task signup", async () => {
    mockAuth();
    mockFrom.mockReturnValue({
      delete: () => ({
        eq: () => ({
          eq: () => ({ error: null }),
        }),
      }),
    });

    const { DELETE } = await import("./task-signup/[id]/route");
    const req = new Request("http://localhost/api/member/events/task-signup/s-1", { method: "DELETE" });
    const res = await DELETE(req, {
      params: Promise.resolve({ id: "s-1" }),
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.cancelled).toBe(true);
  });
});
