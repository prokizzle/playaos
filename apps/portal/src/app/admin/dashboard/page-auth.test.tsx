import type { ReactNode } from "react";

import { describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("./sections/onboarding-section", () => ({ OnboardingSection: () => null }));
vi.mock("./sections/welcome-banner", () => ({ WelcomeBanner: () => null }));
vi.mock("./sections/dashboard-stats", () => ({ DashboardStats: () => null }));
vi.mock("./sections/needs-attention", () => ({ NeedsAttention: () => null }));
vi.mock("./sections/recent-apps-section", () => ({ RecentAppsSection: () => null }));
vi.mock("./sections/activity-feed", () => ({ ActivityFeed: () => null }));
vi.mock("@playa-os/portal-ui/ui/card-section", () => ({
  CardSection: ({ children }: { children?: ReactNode }) => children ?? null,
}));
vi.mock("@/components/onesignal-subscribe", () => ({ OneSignalSubscribe: () => null }));

describe("AdminDashboardPage auth gate (V2)", () => {
  it("calls requireAdminContext before rendering", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new Error("admin only"));
    const { default: AdminDashboardPage } = await import("./page");

    await expect(AdminDashboardPage()).rejects.toThrow("admin only");

    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });
});
