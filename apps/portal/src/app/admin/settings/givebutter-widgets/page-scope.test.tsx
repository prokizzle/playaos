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
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mockGetEventContext }));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: () => null }));
vi.mock("./data", () => ({ loadWidgetSettings: mockLoad }));
vi.mock("./widget-category-section", () => ({ WidgetCategorySection: () => null }));

const { default: AdminGivebutterWidgetsPage } = await import("./page");

const DELEGATE = { orgId: "org-1", profileId: "delegate-1", role: "member" };

describe("givebutter widgets page scope (playa-0i3qp.11.2.27)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(DELEGATE);
    mockGetEventContext.mockResolvedValue({ kind: "annual", year: 2030 });
    mockLoad.mockResolvedValue([]);
  });

  it("scopes a verified finance delegate as an organizer for the manage scope", async () => {
    mockHasAdminRole.mockResolvedValue(true);

    await AdminGivebutterWidgetsPage();

    expect(mockHasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockGetEventContext).toHaveBeenCalledWith({ ...DELEGATE, role: "admin" }, "manage");
  });

  it("reads the year from the request scope, never the active year by itself (playa-0i3qp.11.5.8)", async () => {
    mockHasAdminRole.mockResolvedValue(true);
    mockGetEventContext.mockResolvedValue({ kind: "event", event: { id: "event-1", name: "Burn" }, year: 2041 });
    await AdminGivebutterWidgetsPage();
    expect(mockLoad).toHaveBeenCalledWith("org-1", 2041, "event-1");

    mockGetEventContext.mockResolvedValue({ kind: "annual", year: 2030 });
    await AdminGivebutterWidgetsPage();
    expect(mockLoad).toHaveBeenLastCalledWith("org-1", 2030, undefined);
  });

  it("loads nothing when the scope needs a choice of event or has no year", async () => {
    mockHasAdminRole.mockResolvedValue(true);
    for (const scope of [
      { kind: "event_required", year: 2041, candidates: [] },
      { kind: "year_required", reason: "no_active_year" },
    ]) {
      mockGetEventContext.mockResolvedValue(scope);
      await AdminGivebutterWidgetsPage();
    }
    expect(mockLoad).not.toHaveBeenCalled();
  });

  it("redirects a caller without the finance role before resolving any scope", async () => {
    mockHasAdminRole.mockResolvedValue(false);

    await expect(AdminGivebutterWidgetsPage()).rejects.toThrow("NEXT_REDIRECT /admin");
    expect(mockGetEventContext).not.toHaveBeenCalled();
  });
});
