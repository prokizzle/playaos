import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("./delivery-stats", () => ({
  getEmailDeliveryStats: vi.fn().mockResolvedValue({
    total: 0,
    delivered: 0,
    bounced: 0,
    complained: 0,
    deferred: 0,
    deliveryRate: 0,
    bounceRate: 0,
    complaintRate: 0,
    byType: [],
  }),
  getRecentSuppressions: vi.fn().mockResolvedValue([]),
}));

// DeliveryFilters uses client-side hooks (useSearchParams, useRouter) — stub it
// so the gate test runs in a Node environment without jsdom.
vi.mock("../delivery/delivery-filters", () => ({ DeliveryFilters: () => null }));

const { default: AnalyticsPage } = await import("./page");

describe("admin email analytics page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
  });

  it("gates entry with requireAdminContext", async () => {
    await AnalyticsPage({ searchParams: Promise.resolve({}) });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("rejects non-admins (requireAdminContext throws)", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(AnalyticsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("Forbidden");
  });

  it("renders for admins", async () => {
    const el = await AnalyticsPage({ searchParams: Promise.resolve({}) });
    expect(el).toBeTruthy();
  });
});
