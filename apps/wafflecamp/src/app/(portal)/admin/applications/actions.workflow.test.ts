import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  workflow: vi.fn(),
  requireAdmin: vi.fn(),
  invalidate: vi.fn(),
  profileCache: vi.fn(),
}));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosAdmin: mocks.requireAdmin }));
vi.mock("@/lib/playaos", () => ({ getPlayaos: vi.fn() }));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: vi.fn() }));
vi.mock("@/lib/cache", () => ({
  invalidate: { adminApplications: mocks.invalidate, adminProfiles: mocks.profileCache },
}));
vi.mock("@/lib/analytics", () => ({
  track: vi.fn(),
  EVENTS: {
    INTERVIEWER_ASSIGNED: "assigned",
    INTERVIEW_COMPLETED: "completed",
    RED_FLAG_ADDED: "flag",
    INTERVIEW_SCHEDULED_MANUAL: "scheduled",
    INTERVIEW_NOTE_ADDED: "note",
  },
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => {
    throw new Error("Unexpected database access");
  },
}));

import {
  addInterviewNote,
  addRedFlag,
  approveApplication,
  assignInterviewer,
  markInterviewComplete,
  rejectApplication,
  scheduleManualInterview,
  sendInterviewInvite,
  updateApplicationReferrer,
  waitlistApplication,
} from "./actions";

describe("application workflow consumers", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireAdmin.mockResolvedValue({
      applications: { workflow: mocks.workflow },
      session: { getCurrentMember: async () => ({ id: "admin-1" }) },
    });
  });

  it("keeps public signatures while routing every mutation through authenticated facade", async () => {
    const calls = [
      [() => sendInterviewInvite("app"), { action: "invite" }],
      [() => approveApplication("app"), { action: "transition", to: "approved", activateMemberOnApproval: true }],
      [() => rejectApplication("app", "reason"), { action: "transition", to: "rejected", reason: "reason" }],
      [() => waitlistApplication("app"), { action: "transition", to: "waitlisted", reason: undefined }],
      [() => assignInterviewer("app", null), { action: "assign_interviewer", interviewerId: null }],
      [() => markInterviewComplete("app"), { action: "transition", to: "interviewed" }],
      [() => addRedFlag("app", "flag"), { action: "red_flag", flag: "flag" }],
      [
        () => scheduleManualInterview("app", "2027-01-01T10:00:00Z"),
        { action: "schedule_manual", scheduledAt: "2027-01-01T10:00:00Z" },
      ],
      [() => addInterviewNote("app", "note"), { action: "interview_note", note: "note" }],
      [() => updateApplicationReferrer("app", null), { action: "referrer", referrerUserId: null }],
    ] as const;
    for (const [invoke, payload] of calls) {
      await expect(invoke()).resolves.toMatchObject({ success: true });
      expect(mocks.workflow).toHaveBeenLastCalledWith("app", payload, "admin-1");
    }
    expect(mocks.invalidate).toHaveBeenCalledTimes(calls.length);
  });

  it("does not mutate or invalidate when admin guard fails", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("Admin access required"));
    await expect(approveApplication("app")).resolves.toMatchObject({ success: false });
    expect(mocks.workflow).not.toHaveBeenCalled();
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });
});
