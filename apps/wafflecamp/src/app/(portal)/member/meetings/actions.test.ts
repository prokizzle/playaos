import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rsvp: vi.fn(),
  cancelRsvp: vi.fn(),
  requireMember: vi.fn(),
  track: vi.fn(),
  invalidateMember: vi.fn(),
  invalidateAdmin: vi.fn(),
}));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosMember: mocks.requireMember }));
vi.mock("@/lib/analytics", () => ({
  EVENTS: { MEETING_RSVP_CREATED: "created", MEETING_RSVP_CANCELLED: "cancelled" },
  track: mocks.track,
}));
vi.mock("@/lib/cache", () => ({
  invalidate: { memberMeetings: mocks.invalidateMember, adminMeetings: mocks.invalidateAdmin },
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import { cancelRsvp, rsvpToMeeting } from "./actions";

describe("member meeting actions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireMember.mockResolvedValue({
      member: { id: "member-1" },
      domains: { meetings: { rsvp: mocks.rsvp, cancelRsvp: mocks.cancelRsvp } },
    });
  });

  it("routes RSVP and cancellation through member facade, retaining invalidation and analytics", async () => {
    await rsvpToMeeting("meeting-1", "option-1");
    await cancelRsvp("meeting-1");
    expect(mocks.rsvp).toHaveBeenCalledWith("meeting-1", "option-1", "member-1");
    expect(mocks.cancelRsvp).toHaveBeenCalledWith("meeting-1", "member-1");
    expect(mocks.invalidateMember).toHaveBeenCalledTimes(2);
    expect(mocks.invalidateAdmin).toHaveBeenCalledTimes(2);
    expect(mocks.track).toHaveBeenCalledWith("member-1", "created", {
      meetingId: "meeting-1",
      dateOptionId: "option-1",
    });
    expect(mocks.track).toHaveBeenCalledWith("member-1", "cancelled", { meetingId: "meeting-1" });
  });

  it("does not mutate or invalidate without authenticated member", async () => {
    mocks.requireMember.mockRejectedValue(new Error("Not authenticated"));
    await rsvpToMeeting("meeting-1", "option-1");
    expect(mocks.rsvp).not.toHaveBeenCalled();
    expect(mocks.invalidateMember).not.toHaveBeenCalled();
  });
});
