import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetScope, mockFetch, mockFetchEvent } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockFetch: vi.fn(),
  mockFetchEvent: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@playa-os/portal-data/gates/bulk", () => ({
  fetchAllMemberReadiness: mockFetch,
  fetchEventMemberReadiness: mockFetchEvent,
}));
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
    mockFetchEvent.mockResolvedValue([]);
  });

  it("resolves the request scope as an organizer and reads an annual scope's year", async () => {
    mockGetScope.mockResolvedValue({ kind: "annual", year: 2030 });
    await render();
    expect(mockGetScope).toHaveBeenCalledWith({ ...DELEGATE, role: "admin" }, "manage");
    expect(mockFetch).toHaveBeenCalledWith("org-1", 2030);
    expect(mockFetchEvent).not.toHaveBeenCalled();
  });

  it("reads the selected event's readiness, never its year's annual rows (playa-0i3qp.11.2.62)", async () => {
    mockFetchEvent.mockImplementation(async (_orgId: string, eventId: string) => [
      readiness(eventId === "event-burn" ? "Burn Member" : "Work Weekend Member"),
    ]);

    mockGetScope.mockResolvedValue({ kind: "event", event: { id: "event-burn" }, year: 2041 });
    const burn = await render();
    mockGetScope.mockResolvedValue({ kind: "event", event: { id: "event-weekend" }, year: 2041 });
    const weekend = await render();

    expect(mockFetchEvent).toHaveBeenNthCalledWith(1, "org-1", "event-burn");
    expect(mockFetchEvent).toHaveBeenNthCalledWith(2, "org-1", "event-weekend");
    expect(mockFetch).not.toHaveBeenCalled();
    // Two events of one year render their own rows.
    expect(burn).toContain("Burn Member");
    expect(burn).not.toContain("Work Weekend Member");
    expect(weekend).toContain("Work Weekend Member");
  });

  it("reads no rows when the scope needs a choice of event or has no year", async () => {
    mockGetScope.mockResolvedValue({ kind: "event_required", year: 2041, candidates: [] });
    expect(await render()).toContain("unavailable:event_required");
    mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
    expect(await render()).toContain("unavailable:year_required");
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockFetchEvent).not.toHaveBeenCalled();
  });
});

function readiness(name: string) {
  const gate = { status: "unlocked", requirements: [] };
  return {
    id: name,
    name,
    email: `${name}@example.com`,
    role: "member",
    status: "active",
    readinessPercent: 50,
    gateResults: { active: gate, profile: gate, shift: gate, shelter: gate, admin: gate, overallReadiness: 50 },
    onboarding: { whatsappJoined: false, meownualAcknowledged: false, bikeRentalInterest: null },
    eventRequirements: [],
    shelterSetupPending: false,
    outstandingItems: ["Join WhatsApp"],
  };
}
