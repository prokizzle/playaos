import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetPresenceList, mockGetActiveMembers, mockGetCheckinHistory } = vi.hoisted(
  () => ({
    mockRequireAdminContext: vi.fn(),
    mockGetPresenceList: vi.fn(),
    mockGetActiveMembers: vi.fn(),
    mockGetCheckinHistory: vi.fn(),
  }),
);

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeature: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("./actions", () => ({
  getPresenceList: mockGetPresenceList,
  getActiveMembers: mockGetActiveMembers,
  getCheckinHistory: mockGetCheckinHistory,
}));

vi.mock("./checkin-wrapper", () => ({ CheckinWrapper: () => null }));

const { default: CheckinPage } = await import("./page");
const { CheckinContent } = await import("./checkin-content");

describe("admin checkin page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockGetPresenceList.mockResolvedValue([]);
    mockGetActiveMembers.mockResolvedValue([]);
    mockGetCheckinHistory.mockResolvedValue([]);
  });

  // The page gates entry then defers data loading to <CheckinContent> inside a
  // Suspense boundary, so the fetch assertions live on the content component.
  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await CheckinPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("fetches presence, members, and history when the content renders", async () => {
    await CheckinContent({ orgId: "org-1" });
    expect(mockGetPresenceList).toHaveBeenCalledTimes(1);
    expect(mockGetActiveMembers).toHaveBeenCalledTimes(1);
    expect(mockGetCheckinHistory).toHaveBeenCalledTimes(1);
  });
});
