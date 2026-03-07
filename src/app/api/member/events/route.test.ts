import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiSuccess: vi.fn((data: unknown, status = 200) => Response.json({ success: true, data }, { status })),
  apiError: vi.fn((message: string, status = 400) => Response.json({ success: false, error: message }, { status })),
}));

const mockFindManyEvents = vi.fn();
const mockFindManyRsvps = vi.fn();
const mockFindManyTasks = vi.fn();
const mockFindManySignups = vi.fn();
const mockFindFirstRsvp = vi.fn();
const mockFindFirstTask = vi.fn();
const mockInsertChain = vi.fn();
const mockUpdateChain = vi.fn();
const mockDeleteChain = vi.fn();
const mockSelectChain = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      summerCampEvents: { findMany: (...args: unknown[]) => mockFindManyEvents(...args) },
      summerCampRsvps: {
        findMany: (...args: unknown[]) => mockFindManyRsvps(...args),
        findFirst: (...args: unknown[]) => mockFindFirstRsvp(...args),
      },
      summerCampTasks: {
        findMany: (...args: unknown[]) => mockFindManyTasks(...args),
        findFirst: (...args: unknown[]) => mockFindFirstTask(...args),
      },
      summerCampTaskSignups: { findMany: (...args: unknown[]) => mockFindManySignups(...args) },
    },
    insert: (...args: unknown[]) => mockInsertChain(...args),
    update: (...args: unknown[]) => mockUpdateChain(...args),
    delete: (...args: unknown[]) => mockDeleteChain(...args),
    select: (...args: unknown[]) => mockSelectChain(...args),
  },
}));

import { getAuthenticatedUser } from "@/lib/api/auth";

function mockAuth(overrides?: { user?: unknown; error?: string | null }) {
  const user =
    overrides?.user ??
    ({
      id: "user-1",
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Test Member",
      clerkUserId: "clerk-1",
    } as unknown);
  (getAuthenticatedUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    user,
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
      error: "Unauthorized",
    });

    const { GET } = await import("./route");
    const res = await GET(new Request("http://localhost/api/member/events"));
    expect(res.status).toBe(401);
  });

  it("returns events with RSVPs and tasks", async () => {
    mockAuth();

    mockFindManyEvents.mockResolvedValue([
      {
        id: "evt-1",
        name: "Camp 2026",
        startDate: "2026-06-01",
        endDate: "2026-06-07",
        location: "Desert",
        description: "Fun",
        maxAttendees: 50,
        year: 2026,
        isActive: true,
        orgId: "org-1",
      },
    ]);
    mockFindManyRsvps.mockResolvedValue([
      {
        id: "rsvp-1",
        eventId: "evt-1",
        status: "confirmed",
        nightsAttending: ["fri", "sat"],
        isDayTripOnly: false,
        dietaryRestrictions: null,
        notes: null,
      },
    ]);
    mockFindManyTasks.mockResolvedValue([
      {
        id: "task-1",
        eventId: "evt-1",
        title: "Setup tents",
        description: "Put up tents",
        category: "setup",
        maxSignups: 5,
        requiredSkills: null,
        estimatedHours: 2,
        isActive: true,
        orgId: "org-1",
      },
    ]);
    mockFindManySignups.mockResolvedValue([{ id: "signup-1", taskId: "task-1" }]);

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
    mockFindFirstRsvp.mockResolvedValue(null);

    const returningMock = vi.fn().mockResolvedValue([{ id: "rsvp-new" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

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
    mockFindFirstRsvp.mockResolvedValue({ id: "rsvp-existing" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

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

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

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
    // task has maxSignups = 2
    mockFindFirstTask.mockResolvedValue({ maxSignups: 2 });

    // select count returns 2
    const whereMock = vi.fn().mockResolvedValue([{ count: 2 }]);
    const fromMock = vi.fn(() => ({ where: whereMock }));
    mockSelectChain.mockReturnValue({ from: fromMock });

    const { POST } = await import("./task-signup/route");
    const res = await POST(jsonRequest({ taskId: "11111111-1111-1111-1111-111111111111" }));
    expect(res.status).toBe(409);
  });

  it("creates a task signup", async () => {
    mockAuth();
    // task has maxSignups = 5, count returns 1
    mockFindFirstTask.mockResolvedValue({ maxSignups: 5 });

    const whereMock = vi.fn().mockResolvedValue([{ count: 1 }]);
    const fromMock = vi.fn(() => ({ where: whereMock }));
    mockSelectChain.mockReturnValue({ from: fromMock });

    const returningMock = vi.fn().mockResolvedValue([{ id: "signup-new" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const { POST } = await import("./task-signup/route");
    const res = await POST(jsonRequest({ taskId: "11111111-1111-1111-1111-111111111111" }));
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.data.id).toBe("signup-new");
  });

  it("returns 409 for duplicate signup", async () => {
    mockAuth();
    // task has no maxSignups
    mockFindFirstTask.mockResolvedValue({ maxSignups: null });

    // insert throws unique violation
    const returningMock = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error("unique constraint violation 23505"), { code: "23505" }));
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const { POST } = await import("./task-signup/route");
    const res = await POST(jsonRequest({ taskId: "11111111-1111-1111-1111-111111111111" }));
    expect(res.status).toBe(409);
  });
});

describe("DELETE /api/member/events/task-signup/:id", () => {
  beforeEach(() => vi.clearAllMocks());

  it("cancels a task signup", async () => {
    mockAuth();

    const whereFn = vi.fn().mockResolvedValue(undefined);
    mockDeleteChain.mockReturnValue({ where: whereFn });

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
