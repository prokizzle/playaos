import { describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("./sections/dashboard-header", () => ({ DashboardHeader: () => null }));
vi.mock("./sections/onboarding-section", () => ({ OnboardingSection: () => null }));
vi.mock("./sections/dashboard-stats", () => ({ DashboardStats: () => null }));
vi.mock("./sections/needs-attention", () => ({ NeedsAttention: () => null }));

describe("AdminDashboardPage auth gate (V2)", () => {
  it("calls requireAdminContext before rendering", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new Error("admin only"));
    const { default: AdminDashboardPage } = await import("./page");

    await expect(AdminDashboardPage()).rejects.toThrow("admin only");

    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });
});
