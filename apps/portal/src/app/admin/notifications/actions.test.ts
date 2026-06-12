import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  addBreadcrumb: vi.fn(),
  captureMessage: vi.fn(),
}));

// Mock logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
}));

// Mock cache
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminEmail: vi.fn(), adminNotifications: vi.fn() },
}));

// Mock auth
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-1",
    userId: "admin-1",
    clerkUserId: "clerk-1",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-1",
    userId: "admin-1",
    clerkUserId: "clerk-1",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

// Mock Drizzle
const mockFindFirst = vi.hoisted(() => vi.fn());
const mockInsert = vi.hoisted(() => vi.fn());

const mockSelect = vi.hoisted(() => vi.fn());
const mockSelectFrom = vi.hoisted(() => vi.fn());
const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockSelectOrderBy = vi.hoisted(() => vi.fn());
const mockSelectLimit = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  db: {
    query: {
      profiles: { findFirst: mockFindFirst },
    },
    insert: mockInsert,
    select: (...args: unknown[]) => {
      mockSelect(...args);
      return {
        from: (...fArgs: unknown[]) => {
          mockSelectFrom(...fArgs);
          return {
            where: (...wArgs: unknown[]) => {
              mockSelectWhere(...wArgs);
              return {
                orderBy: (...oArgs: unknown[]) => {
                  mockSelectOrderBy(...oArgs);
                  return {
                    limit: (...lArgs: unknown[]) => {
                      mockSelectLimit(...lArgs);
                      return mockSelectLimit.mock.results[mockSelectLimit.mock.calls.length - 1]?.value ?? [];
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  },
}));

// Mock OneSignal
vi.mock("@playa-os/portal-data/notifications/onesignal", () => ({
  sendOneSignalNotification: vi.fn().mockResolvedValue({ success: true, recipients: 10, notification_id: "n-1" }),
}));

// Mock plan limits
const mockCheckPlanLimit = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-data/gates/plan-limits", () => ({
  checkPlanLimit: mockCheckPlanLimit,
}));

import { sendOneSignalNotification } from "@playa-os/portal-data/notifications/onesignal";

import { getNotificationHistory, sendPushNotification } from "./actions";

describe("sendPushNotification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckPlanLimit.mockResolvedValue(undefined);
    mockFindFirst.mockResolvedValue({ role: "admin" });
    mockInsert.mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) });
  });
  it("rejects when monthly broadcast limit reached", async () => {
    const { PlanLimitError } = await import("@playa-os/portal-infra/errors/errors");
    mockCheckPlanLimit.mockRejectedValueOnce(
      new PlanLimitError({ limitName: "broadcasts", currentCount: 100, maxAllowed: 100, planName: "Free" }),
    );
    mockFindFirst.mockResolvedValue({ role: "admin" });

    const result = await sendPushNotification({ segments: ["All"], title: "Test", body: "Test" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("Free plan allows 100 monthly broadcasts");
    }
  });

  it("sends notification when under broadcast limit", async () => {
    const result = await sendPushNotification({ segments: ["All"], title: "Test", body: "Test body" });
    expect(result.success).toBe(true);
  });

  it("rejects non-admin role", async () => {
    // Action now reads role from requireAdminContext's returned ctx (no DB call).
    // Override the mock for this test to simulate a member returned by the gate.
    const { requireAdminContext } = await import("@playa-os/portal-auth/context");
    vi.mocked(requireAdminContext).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "member-1",
      userId: "member-1",
      clerkUserId: "clerk-1",
      clerkOrgId: "clerk-org-1",
      role: "member",
      email: "member@test.com",
    } as never);

    const result = await sendPushNotification({ segments: ["All"], title: "Test", body: "Test body" });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Admin access required");
  });

  it("rejects title over 100 characters", async () => {
    const result = await sendPushNotification({
      segments: ["All"],
      title: "A".repeat(101),
      body: "Test",
    });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Title");
  });

  it("rejects empty title", async () => {
    const result = await sendPushNotification({
      segments: ["All"],
      title: "",
      body: "Test",
    });
    expect(result.success).toBe(false);
  });

  it("rejects body over 500 characters", async () => {
    const result = await sendPushNotification({
      segments: ["All"],
      title: "Test",
      body: "B".repeat(501),
    });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Body");
  });

  it("rejects empty segments", async () => {
    const result = await sendPushNotification({
      segments: [],
      title: "Test",
      body: "Test body",
    });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("segment");
  });

  it("logs failure when OneSignal returns error", async () => {
    vi.mocked(sendOneSignalNotification).mockResolvedValueOnce({
      success: false,
      error: "API error",
    });

    const result = await sendPushNotification({ segments: ["All"], title: "Test", body: "Test body" });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toBe("Something went wrong. Please try again.");
    expect(mockInsert).toHaveBeenCalled();
  });

  it("uses fallback 'Unknown error' and 'Failed to send notification' when OneSignal error is undefined", async () => {
    vi.mocked(sendOneSignalNotification).mockResolvedValueOnce({
      success: false,
      error: undefined,
    });

    const result = await sendPushNotification({ segments: ["All"], title: "Test", body: "Test body" });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toBe("Something went wrong. Please try again.");
    expect(mockInsert).toHaveBeenCalled();
  });
});

describe("getNotificationHistory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns mapped notification log entries", async () => {
    mockSelectLimit.mockReturnValueOnce([
      {
        id: "n-1",
        category: "admin_broadcast",
        title: "Test",
        body: "Test body",
        data: { segments: ["All"] },
        status: "sent",
        error: null,
        sentAt: "2026-03-10T00:00:00Z",
        createdAt: "2026-03-10T00:00:00Z",
      },
    ]);

    const result = await getNotificationHistory();

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data).toHaveLength(1);
    expect(result.data[0].id).toBe("n-1");
    expect(result.data[0].sent_at).toBe("2026-03-10T00:00:00Z");
    expect(result.data[0].created_at).toBe("2026-03-10T00:00:00Z");
  });

  it("returns empty array when no logs", async () => {
    mockSelectLimit.mockReturnValueOnce([]);

    const result = await getNotificationHistory();
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data).toEqual([]);
  });

  it("handles null data field", async () => {
    mockSelectLimit.mockReturnValueOnce([
      {
        id: "n-2",
        category: "admin_broadcast",
        title: "Test",
        body: "Body",
        data: null,
        status: "sent",
        error: null,
        sentAt: null,
        createdAt: "2026-03-10T00:00:00Z",
      },
    ]);

    const result = await getNotificationHistory();
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data[0].data).toEqual({});
  });
});
