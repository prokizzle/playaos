import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetWaiverVars, mockGetRequestEventContext } = vi.hoisted(() => ({
  mockGetWaiverVars: vi.fn(),
  mockGetRequestEventContext: vi.fn(),
}));

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeature: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@playa-os/portal-data/waivers/vars", () => ({ getWaiverVars: mockGetWaiverVars }));
vi.mock("@/lib/request-event-context", () => ({ getRequestEventContext: mockGetRequestEventContext }));
vi.mock("@/lib/waivers/templates", () => ({ WAIVER_TEMPLATES: [] }));
vi.mock("./actions", () => ({ publishWaiver: vi.fn() }));
vi.mock("./waiver-chat", () => ({ WaiverChat: () => null }));

const { default: WaiverBuilderPage } = await import("./page");

describe("WaiverBuilderPage preview vars", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetWaiverVars.mockResolvedValue({ campName: "Camp", eventYear: 2030 });
  });

  it("previews with the selected event's year, matching the published document", async () => {
    mockGetRequestEventContext.mockResolvedValue({ id: "event-1", startDate: "2030-08-01" });

    await WaiverBuilderPage();

    expect(mockGetWaiverVars).toHaveBeenCalledWith("org-1", 2030);
  });

  it("falls back to the org's active year without a selected event", async () => {
    mockGetRequestEventContext.mockResolvedValue(undefined);

    await WaiverBuilderPage();

    expect(mockGetWaiverVars).toHaveBeenCalledWith("org-1", undefined);
  });
});
