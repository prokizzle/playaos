import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetScope, mockFetch } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockFetch: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@playa-os/portal-data/gates/bulk", () => ({ fetchAllMemberReadiness: mockFetch }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mockGetScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: ({ scope }: { scope: { kind: string } }) => <p>unavailable:{scope.kind}</p>,
}));

const { default: ReadinessReportPage } = await import("./page");

const DELEGATE = { orgId: "org-1", profileId: "delegate-1", role: "member" };
const render = async () => renderToStaticMarkup(await ReadinessReportPage({ searchParams: Promise.resolve({}) }));

describe("readiness report scope (playa-0i3qp.11.5.8)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue(DELEGATE);
    mockFetch.mockResolvedValue([]);
  });

  it("resolves the request scope as an organizer and reads that scope's year", async () => {
    mockGetScope.mockResolvedValue({ kind: "event", event: { id: "event-1" }, year: 2041 });
    await render();
    expect(mockGetScope).toHaveBeenCalledWith({ ...DELEGATE, role: "admin" }, "manage");
    expect(mockFetch).toHaveBeenCalledWith("org-1", 2041);

    mockGetScope.mockResolvedValue({ kind: "annual", year: 2030 });
    await render();
    expect(mockFetch).toHaveBeenLastCalledWith("org-1", 2030);
  });

  it("reads no rows when the scope needs a choice of event or has no year", async () => {
    mockGetScope.mockResolvedValue({ kind: "event_required", year: 2041, candidates: [] });
    expect(await render()).toContain("unavailable:event_required");
    mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
    expect(await render()).toContain("unavailable:year_required");
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
