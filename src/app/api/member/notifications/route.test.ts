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

const mockFindFirstProfile = vi.fn();
const mockUpdateChain = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      profiles: { findFirst: (...args: unknown[]) => mockFindFirstProfile(...args) },
    },
    update: (...args: unknown[]) => mockUpdateChain(...args),
  },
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
    user: {
      id: userId,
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
    mockFindFirstProfile.mockResolvedValue({ pushNotificationPrefs: null });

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
    mockFindFirstProfile.mockResolvedValue({
      pushNotificationPrefs: {
        shift_reminders: false,
        payment_reminders: false,
      },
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
    mockFindFirstProfile.mockResolvedValue(null);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(404);
  });
});

// =============================================================================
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

    // First call: read current prefs
    mockFindFirstProfile.mockResolvedValue({
      pushNotificationPrefs: {
        shift_reminders: true,
        event_updates: true,
        camp_announcements: true,
        payment_reminders: true,
        document_requests: true,
      },
    });

    const capturedUpdate: Record<string, unknown> = {};
    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn((data: Record<string, unknown>) => {
      Object.assign(capturedUpdate, data);
      return { where: whereMock };
    });
    mockUpdateChain.mockReturnValue({ set: setMock });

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
    const writtenPrefs = capturedUpdate.pushNotificationPrefs as Record<string, boolean>;
    expect(writtenPrefs.shift_reminders).toBe(false);
    expect(writtenPrefs.event_updates).toBe(false);
    expect(writtenPrefs.camp_announcements).toBe(true);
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
});
