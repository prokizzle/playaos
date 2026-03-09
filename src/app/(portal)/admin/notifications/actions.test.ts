import { describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
}));

// Mock cache
vi.mock("@/lib/cache", () => ({
  invalidate: { adminEmail: vi.fn() },
}));

// Mock auth
vi.mock("@/lib/auth/clerk", () => ({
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

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      profiles: { findFirst: mockFindFirst },
    },
    insert: mockInsert,
  },
}));

// Mock OneSignal
vi.mock("@/lib/notifications/onesignal", () => ({
  sendOneSignalNotification: vi.fn().mockResolvedValue({ success: true, recipients: 10, notification_id: "n-1" }),
}));

// Mock plan limits
const mockCheckPlanLimit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/gates/plan-limits", () => ({
  checkPlanLimit: mockCheckPlanLimit,
}));

import { sendPushNotification } from "./actions";

describe("sendPushNotification", () => {
  it("rejects when monthly broadcast limit reached", async () => {
    const { PlanLimitError } = await import("@/lib/errors/errors");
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
    mockCheckPlanLimit.mockResolvedValue(undefined);
    mockFindFirst.mockResolvedValue({ role: "admin" });
    mockInsert.mockReturnValue({
      values: vi.fn().mockResolvedValue(undefined),
    });

    const result = await sendPushNotification({ segments: ["All"], title: "Test", body: "Test body" });
    expect(result.success).toBe(true);
  });
});
