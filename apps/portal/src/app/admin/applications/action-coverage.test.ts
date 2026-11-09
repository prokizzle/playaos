import fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "./actions.test-harness";

import { dbAdmin } from "@playa-os/db/client";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasCampaignsIntegration } from "@playa-os/portal-data/email/providers/campaigns";
import { ApplicationStatusEmail } from "@playa-os/portal-data/email/templates/application-status";
import { sendPush } from "@playa-os/portal-data/notifications/push";
import { cancelInterviewBooking, createInterviewBooking } from "@playa-os/portal-data/scheduling/booking";
import { emitApplicationStatusChanged } from "@playa-os/portal-data/webhooks/emit";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import {
  approveApplication,
  assignInterviewer,
  getActiveInterviewers,
  rejectApplication,
  scheduleInterviewManually,
  sendInterviewInvite,
  waitlistApplication,
} from "./actions";
import {
  drizzleFindFirstQueue,
  drizzleSelectQueue,
  mockTransition,
  okTransition,
  resetDrizzleMock,
  seedSuccessfulInvite,
} from "./actions.test-harness";

vi.mock("@playa-os/portal-data/scheduling/booking", () => ({
  cancelInterviewBooking: vi.fn(),
  createInterviewBooking: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  resetDrizzleMock();
  vi.mocked(createInterviewBooking)
    .mockReset()
    .mockResolvedValue({
      success: true,
      data: { bookingId: "booking-1", startsAt: input.startsAt, endsAt: input.endsAt },
    });
  vi.mocked(cancelInterviewBooking).mockReset().mockResolvedValue({ success: true });
  mockTransition.mockReset().mockResolvedValue(okTransition());
});

const input = {
  interviewerId: "interviewer-1",
  startsAt: "2026-10-06T10:00:00Z",
  endsAt: "2026-10-06T11:00:00Z",
  timezone: "America/Chicago",
};
function seedSchedule(status: string | null = "invite_sent", name: string | null = "Candidate") {
  drizzleFindFirstQueue.push(
    { id: "app-1", userId: "user-1", status },
    { id: "link-1" },
    { name, email: "candidate@example.com" },
    { id: "interviewer-1", isActive: true },
  );
}

describe("manual interview scheduling", () => {
  it.each(["applicationId", "interviewerId", "startsAt", "endsAt"])("requires %s", async (field) => {
    const result = await scheduleInterviewManually(field === "applicationId" ? "" : "app-1", {
      ...input,
      ...(field === "applicationId" ? {} : { [field]: "" }),
    });
    expect(result).toEqual({ error: "Missing required fields" });
    expect(dbAdmin.query.applications.findFirst).not.toHaveBeenCalled();
  });
  it.each([{ startsAt: "invalid" }, { endsAt: "invalid" }])("rejects invalid dates %j", async (value) => {
    expect(await scheduleInterviewManually("app-1", { ...input, ...value })).toEqual({ error: "Invalid date/time" });
  });
  it.each([input.startsAt, "2026-10-06T09:00:00Z"])("rejects nonpositive duration ending %s", async (endsAt) => {
    expect(await scheduleInterviewManually("app-1", { ...input, endsAt })).toEqual({
      error: "End time must be after start time",
    });
  });
  it("requires an application", async () => {
    expect(await scheduleInterviewManually("app-1", input)).toEqual({ error: "Application not found" });
  });
  it.each([
    ["pending", "Send the vibe check invite first, then schedule manually"],
    ["approved", "Cannot manually schedule from status 'approved'"],
    [null, "Cannot manually schedule from status 'unknown'"],
  ])("rejects status %s", async (status, error) => {
    seedSchedule(status);
    expect(await scheduleInterviewManually("app-1", input)).toEqual({ error });
    expect(createInterviewBooking).not.toHaveBeenCalled();
  });
  it.each([
    [[], "No active booking link configured for this org"],
    [[{ id: "link-1" }], "Applicant profile not found"],
    [[{ id: "link-1" }, { email: "candidate@example.com" }], "Interviewer not found"],
    [
      [{ id: "link-1" }, { email: "candidate@example.com" }, { id: "interviewer-1", isActive: false }],
      "Interviewer is not active",
    ],
  ])("rejects missing or inactive prerequisites %j", async (rows, error) => {
    drizzleFindFirstQueue.push({ id: "app-1", userId: "user-1", status: "invite_sent" }, ...rows);
    expect(await scheduleInterviewManually("app-1", input)).toEqual({ error });
    expect(createInterviewBooking).not.toHaveBeenCalled();
    expect(dbAdmin.insert).not.toHaveBeenCalled();
  });
  it.each(["Candidate", null])("creates booking with candidate name %s", async (name) => {
    seedSchedule("invite_sent", name);
    expect(await scheduleInterviewManually("app-1", input)).toEqual({ success: true, bookingId: "booking-1" });
    expect(createInterviewBooking).toHaveBeenCalledWith({
      applicationId: "app-1",
      orgId: "org-1",
      bookingLinkId: "link-1",
      interviewerId: "interviewer-1",
      candidateName: name ?? "Applicant",
      candidateEmail: "candidate@example.com",
      candidateTimezone: input.timezone,
      startsAt: new Date(input.startsAt),
      endsAt: new Date(input.endsAt),
    });
    expect(dbAdmin.insert).toHaveBeenCalled();
    expect(invalidate.adminApplicationDetail).toHaveBeenCalledWith("app-1");
  });
  it("returns a booking failure without an audit entry", async () => {
    seedSchedule();
    vi.mocked(createInterviewBooking).mockResolvedValueOnce({
      success: false,
      error: "Calendar unavailable",
      status: 503,
    });
    expect(await scheduleInterviewManually("app-1", input)).toEqual({ error: "Calendar unavailable" });
    expect(dbAdmin.insert).not.toHaveBeenCalled();
    expect(invalidate.adminApplications).not.toHaveBeenCalled();
  });
  it.each([true, false])("reschedules with existing booking: %s", async (existing) => {
    drizzleFindFirstQueue.push(
      { id: "app-1", userId: "user-1", status: "interview_scheduled" },
      existing ? { id: "old-booking" } : null,
    );
    drizzleFindFirstQueue.push(
      { id: "link-1" },
      { name: "Candidate", email: "candidate@example.com" },
      { id: "interviewer-1", isActive: true },
    );
    expect(await scheduleInterviewManually("app-1", input)).toEqual({ success: true, bookingId: "booking-1" });
    if (existing) {
      expect(cancelInterviewBooking).toHaveBeenCalledWith({
        bookingId: "old-booking",
        orgId: "org-1",
        cancelledBy: "admin-user",
        reason: "Rescheduled by admin",
      });
      expect(vi.mocked(cancelInterviewBooking).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(createInterviewBooking).mock.invocationCallOrder[0] ?? 0,
      );
    } else expect(cancelInterviewBooking).not.toHaveBeenCalled();
  });
  it("aborts rescheduling when cancellation fails", async () => {
    drizzleFindFirstQueue.push({ id: "app-1", userId: "user-1", status: "interview_scheduled" }, { id: "old-booking" });
    vi.mocked(cancelInterviewBooking).mockResolvedValueOnce({ success: false, error: "Cancellation failed" });
    expect(await scheduleInterviewManually("app-1", input)).toEqual({ error: "Cancellation failed" });
    expect(createInterviewBooking).not.toHaveBeenCalled();
  });
  it("requires admin authorization before accessing data", async () => {
    vi.mocked(requireAdminContext).mockRejectedValueOnce(new Error("Forbidden"));
    await expect(scheduleInterviewManually("app-1", input)).rejects.toThrow("Forbidden");
    expect(dbAdmin.query.applications.findFirst).not.toHaveBeenCalled();
  });
});

it("lists active interviewers with a fallback for missing profile names", async () => {
  drizzleSelectQueue.push([
    { id: "i-1", userId: "u-1", name: "Alice", isActive: true },
    { id: "i-2", userId: "u-2", name: null, isActive: true },
  ]);
  expect(await getActiveInterviewers()).toEqual([
    { id: "i-1", userId: "u-1", name: "Alice", isActive: true },
    { id: "i-2", userId: "u-2", name: "Unknown", isActive: true },
  ]);
});
it("unassigns an application with no previous interviewer without an audit record", async () => {
  drizzleSelectQueue.push([{ assignedInterviewerId: null }]);
  expect(await assignInterviewer("app-1", null)).toEqual({ success: true });
  expect(dbAdmin.insert).not.toHaveBeenCalled();
});
it("invites when the profile status lookup is empty", async () => {
  seedSuccessfulInvite();
  drizzleSelectQueue[2] = []; // after the unlocked read and the locked re-read
  expect(await sendInterviewInvite("app-1")).toEqual({ success: true });
});
it("logs campaign lookup errors without failing committed approval", async () => {
  vi.mocked(hasCampaignsIntegration).mockRejectedValueOnce(new Error("Campaign unavailable"));
  expect(await approveApplication("app-1")).toEqual({ success: true });
  expect(logError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ action: "approval.brevo_drip" }));
});
it.each([approveApplication, rejectApplication, waitlistApplication])(
  "logs rejected webhooks for %s",
  async (action) => {
    vi.mocked(emitApplicationStatusChanged).mockRejectedValueOnce(new Error("Webhook unavailable"));
    expect(await action("app-1", "reason")).toEqual({ success: true });
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: `${action.name}.emitWebhook` }),
    );
  },
);
it("logs rejected invite webhooks", async () => {
  seedSuccessfulInvite();
  vi.mocked(emitApplicationStatusChanged).mockRejectedValueOnce(new Error("Webhook unavailable"));
  expect(await sendInterviewInvite("app-1")).toEqual({ success: true });
  expect(logError).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({ action: "sendInterviewInvite.emitWebhook" }),
  );
});
it.each([approveApplication, rejectApplication, waitlistApplication])(
  "uses a fallback first name for %s",
  async (action) => {
    mockTransition.mockResolvedValueOnce(okTransition({ profileName: null }));
    expect(await action("app-1", "reason")).toEqual({ success: true });
    expect(ApplicationStatusEmail).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: action === approveApplication ? "Camper" : "Applicant" }),
    );
  },
);
it.each([rejectApplication, waitlistApplication])("skips notifications for missing email in %s", async (action) => {
  mockTransition.mockResolvedValueOnce(okTransition({ profileEmail: null }));
  expect(await action("app-1", "reason")).toEqual({ success: true });
  expect(sendPush).not.toHaveBeenCalled();
});
it("surfaces waitlist transition failures without invalidating", async () => {
  mockTransition.mockResolvedValueOnce({ ok: false, error: "Invalid transition" });
  expect(await waitlistApplication("app-1")).toEqual({ error: "Invalid transition" });
  expect(invalidate.adminApplications).not.toHaveBeenCalled();
});
it("withholds Crowded payment guidance when the profile lookup is empty", async () => {
  drizzleSelectQueue.push(
    [{ financialProvider: "crowded", crowdedChapterId: "chapter-1", crowdedStatus: "active" }],
    [],
  );
  expect(await approveApplication("app-1")).toEqual({ success: true });
  expect(vi.mocked(ApplicationStatusEmail).mock.calls.at(-1)?.[0]).not.toHaveProperty("paymentLink");
});

it("rejects generated nonpositive scheduling durations before any IO", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 0, max: 2000000000000 }),
      fc.integer({ min: 0, max: 86400000 }),
      async (start, offset) => {
        const result = await scheduleInterviewManually("app-1", {
          ...input,
          startsAt: new Date(start).toISOString(),
          endsAt: new Date(start - offset).toISOString(),
        });
        expect(result).toEqual({ error: "End time must be after start time" });
        expect(createInterviewBooking).not.toHaveBeenCalled();
        expect(dbAdmin.query.applications.findFirst).not.toHaveBeenCalled();
      },
    ),
    { seed: 20261005, numRuns: 100 },
  );
});

it("includes payment guidance when the organization does not use Crowded", async () => {
  drizzleSelectQueue.push([{ financialProvider: "givebutter" }]);
  expect(await approveApplication("app-1")).toEqual({ success: true });
  expect(ApplicationStatusEmail).toHaveBeenCalledWith(
    expect.objectContaining({ paymentLink: "https://test-camp.playaos.app/member/pay-dues" }),
  );
});
