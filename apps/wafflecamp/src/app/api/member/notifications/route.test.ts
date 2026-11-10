import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

// --- Mocks ---

const mockServiceFrom = vi.fn();

vi.mock("@/lib/playaos", async () => {
  const { buildPushPreferences } = await import("@/lib/playaos/domains/push-preferences");
  return {
    getPlayaos: () => ({
      preferences: buildPushPreferences(() => {
        throw new Error("REST touched");
      }, "legacy"),
    }),
  };
});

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

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET, PATCH } = await import("./route");

function makeGetRequest(): NextRequest {
  return new Request("http://localhost/api/member/notifications", {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePatchRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/notifications", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAuth(userId = "user-1") {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: userId } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: {} as any,
    error: null,
  });
}

// =============================================================================
// GET /api/member/notifications
// =============================================================================

describe("GET /api/member/notifications", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns default preferences when no prefs stored", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: { push_notification_prefs: null },
            error: null,
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.topics).toHaveLength(5);

    for (const topic of body.topics) {
      expect(topic.enabled).toBe(true);
      expect(topic.id).toBeDefined();
      expect(topic.label).toBeDefined();
    }
  });

  it("returns stored preferences merged with defaults", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: {
              push_notification_prefs: {
                shift_reminders: false,
                payment_reminders: false,
              },
            },
            error: null,
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();

    const shiftTopic = body.topics.find((t: { id: string }) => t.id === "shift_reminders");
    expect(shiftTopic.enabled).toBe(false);
    expect(shiftTopic.label).toBe("Shift Reminders");

    const paymentTopic = body.topics.find((t: { id: string }) => t.id === "payment_reminders");
    expect(paymentTopic.enabled).toBe(false);

    const eventTopic = body.topics.find((t: { id: string }) => t.id === "event_updates");
    expect(eventTopic.enabled).toBe(true);
  });

  it("returns 404 when profile not found", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            data: null,
            error: { message: "No rows found" },
          }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(404);
  });

  // --- Branch coverage: line 41 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 41 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 52 `!profile` true branch (queryError is null but profile is null) ---
  it("returns 404 when queryError is null but profile is null (line 52 !profile branch)", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({ data: null, error: null }),
        }),
      }),
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(404);
  });
});

// =============================================================================
// GET catch-block coverage
// =============================================================================

describe("GET /api/member/notifications — catch branch", () => {
  beforeEach(() => vi.resetAllMocks());

  // --- Branch coverage: lines 67-68 catch block ---
  it("returns 500 when profile query throws unexpectedly (lines 67-68 catch branch)", async () => {
    mockAuth();
    mockServiceFrom.mockImplementation(() => {
      throw new Error("Connection refused");
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch notification preferences");
  });
});

// PATCH /api/member/notifications
// =============================================================================

describe("PATCH /api/member/notifications", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await PATCH(makePatchRequest({ shift_reminders: false }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for empty update", async () => {
    mockAuth();
    const res = await PATCH(makePatchRequest({}));
    expect(res.status).toBe(400);
  });

  it("updates specific topic preferences", async () => {
    mockAuth();
    let callCount = 0;
    const mockUpdate = vi.fn().mockReturnValue({
      eq: () => ({ error: null }),
    });

    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // Read current prefs
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                data: {
                  push_notification_prefs: {
                    shift_reminders: true,
                    event_updates: true,
                    camp_announcements: true,
                    payment_reminders: true,
                    document_requests: true,
                  },
                },
                error: null,
              }),
            }),
          }),
        };
      }
      // Update
      return { update: mockUpdate };
    });

    const res = await PATCH(makePatchRequest({ shift_reminders: false, event_updates: false }));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);

    const shiftTopic = body.topics.find((t: { id: string }) => t.id === "shift_reminders");
    expect(shiftTopic.enabled).toBe(false);

    const eventTopic = body.topics.find((t: { id: string }) => t.id === "event_updates");
    expect(eventTopic.enabled).toBe(false);

    const campTopic = body.topics.find((t: { id: string }) => t.id === "camp_announcements");
    expect(campTopic.enabled).toBe(true);

    // Verify merged prefs were written
    const updateArg = mockUpdate.mock.calls[0][0];
    expect(updateArg.push_notification_prefs.shift_reminders).toBe(false);
    expect(updateArg.push_notification_prefs.event_updates).toBe(false);
    expect(updateArg.push_notification_prefs.camp_announcements).toBe(true);
  });

  it("rejects invalid topic values", async () => {
    mockAuth();
    const res = await PATCH(makePatchRequest({ shift_reminders: "yes" }));
    expect(res.status).toBe(400);
  });

  it("ignores unknown topic keys", async () => {
    mockAuth();
    // Zod strips unknown keys, so only valid topics pass through
    // If only unknown keys provided, result is empty → 400
    const res = await PATCH(makePatchRequest({ unknown_topic: true }));
    expect(res.status).toBe(400);
  });

  // --- Branch coverage: line 79 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 79 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));

    const res = await PATCH(makePatchRequest({ shift_reminders: false }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 103 `profile?.push_notification_prefs ?? {}` when profile is null ---
  it("returns 404 and writes nothing when the profile read comes back empty", async () => {
    mockAuth();

    let callCount = 0;
    const mockUpdate = vi.fn().mockReturnValue({
      eq: () => ({ error: null }),
    });

    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // An empty read used to be merged into the defaults and written back,
        // silently resetting every other preference.
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: null, error: null }),
            }),
          }),
        };
      }
      return { update: mockUpdate };
    });

    const res = await PATCH(makePatchRequest({ shift_reminders: false }));
    expect(res.status).toBe(404);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  // --- Branch coverage: line 123 `err instanceof Error` false branch ---
  it("returns 'Failed to update notification preferences' when non-Error is thrown (line 123 false branch)", async () => {
    mockAuth();

    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { push_notification_prefs: null }, error: null }),
            }),
          }),
        };
      }
      return {
        update: () => ({
          eq: () => ({ error: { message: "constraint", code: "23505" } }), // plain object, not Error
        }),
      };
    });

    const res = await PATCH(makePatchRequest({ shift_reminders: false }));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "Failed to update notification preferences" });
  });

  // Branch: line 123 `err instanceof Error ? err.message : ...` true side — real Error thrown
  it("returns err.message when update throws a real Error instance (line 123 true branch)", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({ data: { push_notification_prefs: null }, error: null }),
            }),
          }),
        };
      }
      return {
        update: () => {
          throw new Error("DB connection dropped");
        },
      };
    });
    const res = await PATCH(makePatchRequest({ shift_reminders: false }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("DB connection dropped");
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: ?? true right sides
// ---------------------------------------------------------------------------

describe("GET /api/member/notifications — ?? true branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // Branch: line 63 `prefs[topic] ?? true` right side — stored prefs has null for a topic
  it("uses true when stored prefs has null for a topic (line 63 ?? branch)", async () => {
    mockAuth();
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => ({
            // null overrides DEFAULT_PREFS true, so prefs["shift_reminders"] is null → ?? true
            data: { push_notification_prefs: { shift_reminders: null } },
            error: null,
          }),
        }),
      }),
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    const topic = body.topics.find((t: { id: string }) => t.id === "shift_reminders");
    expect(topic.enabled).toBe(true);
  });
});

describe("PATCH /api/member/notifications — ?? true branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // Branch: line 118 `merged[topic] ?? true` right side — stored prefs has null for a topic
  it("uses true when merged prefs has null for a topic (line 118 ?? branch)", async () => {
    mockAuth();
    let callCount = 0;
    mockServiceFrom.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          select: () => ({
            eq: () => ({
              single: () => ({
                // stored has null for event_updates → merged will have null for it
                data: { push_notification_prefs: { event_updates: null } },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        update: () => ({ eq: () => ({ error: null }) }),
      };
    });
    // Update shift_reminders only; event_updates stays null in merged
    const res = await PATCH(makePatchRequest({ shift_reminders: false }));
    expect(res.status).toBe(200);
    const body = await res.json();
    const topic = body.topics.find((t: { id: string }) => t.id === "event_updates");
    // null ?? true → enabled = true (right branch taken)
    expect(topic.enabled).toBe(true);
  });
});
