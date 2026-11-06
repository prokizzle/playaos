import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockHasAdminRole, mockRequireOrgContext, mockGetEventContext, mockLoad } = vi.hoisted(() => ({
  mockHasAdminRole: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockGetEventContext: vi.fn(),
  mockLoad: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  },
}));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mockRequireOrgContext }));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveCampYear: vi.fn().mockResolvedValue(2030) }));
vi.mock("@/lib/request-event-context", () => ({ getRequestEventContext: mockGetEventContext }));
vi.mock("./data", () => ({ loadWidgetSettings: mockLoad }));
vi.mock("./widget-category-section", () => ({ WidgetCategorySection: () => null }));

const { default: AdminGivebutterWidgetsPage } = await import("./page");

const DELEGATE = { orgId: "org-1", profileId: "delegate-1", role: "member" };

describe("givebutter widgets page scope (playa-0i3qp.11.2.27)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(DELEGATE);
    mockGetEventContext.mockResolvedValue(undefined);
    mockLoad.mockResolvedValue([]);
  });

  it("scopes a verified finance delegate as an organizer for the manage scope", async () => {
    mockHasAdminRole.mockResolvedValue(true);

    await AdminGivebutterWidgetsPage();

    expect(mockHasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockGetEventContext).toHaveBeenCalledWith({ ...DELEGATE, role: "admin" }, "manage");
  });

  it("redirects a caller without the finance role before resolving any scope", async () => {
    mockHasAdminRole.mockResolvedValue(false);

    await expect(AdminGivebutterWidgetsPage()).rejects.toThrow("NEXT_REDIRECT /admin");
    expect(mockGetEventContext).not.toHaveBeenCalled();
  });
});
