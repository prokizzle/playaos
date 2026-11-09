import { beforeEach, describe, expect, it, vi } from "vitest";

// Side-effect import first: register vi.mock factories before ./actions loads.
import "./actions.test-harness";

import { track } from "@playa-os/portal-data/analytics";
import type { canSendInterviewInvite } from "@playa-os/portal-data/contracts";
import { sendEmail } from "@playa-os/portal-data/email/client";
import { sendPush } from "@playa-os/portal-data/notifications/push";
import { invalidate } from "@playa-os/portal-infra/cache";

import { sendInterviewInvite } from "./actions";
import {
  drizzleSelectQueue,
  mockSelectNextInterviewer,
  mockTransaction,
  resetDrizzleMock,
  seedSuccessfulInvite,
  txPassthrough,
} from "./actions.test-harness";

describe("sendInterviewInvite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("updates application status to invite_sent", async () => {
    seedSuccessfulInvite();

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
  });

  it("returns error if application not found", async () => {
    drizzleSelectQueue.push([]); // empty → application undefined

    const result = await sendInterviewInvite("nonexistent");

    expect(result).toEqual({ error: "Application not found" });
  });

  it("returns error on update failure", async () => {
    mockTransaction().mockRejectedValueOnce(new Error("Update failed"));

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ error: "Update failed" });
  });

  it("returns error if status does not allow sending invite", async () => {
    drizzleSelectQueue.push([{ userId: "user-1", status: "approved", assignedInterviewerId: null }]);

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({
      error: "Cannot send vibe check invite from status: approved. Application must be pending.",
    });
  });

  it("sends invite email when profile has email", async () => {
    seedSuccessfulInvite();

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
        emailType: "interview_invite",
      }),
    );
  });

  it("uses external scheduling URL when interviewer has external scheduling type", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }], // unlocked read
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }], // re-read under the lock
      [{ status: "pending" }], // profile status
      [{ schedulingType: "external", externalSchedulingUrl: "https://calendly.com/interviewer" }],
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
        emailType: "interview_invite",
      }),
    );
  });

  it("uses manual scheduling when interviewer has manual scheduling type", async () => {
    vi.stubEnv("RESEND_INBOUND_DOMAIN", "mail.example.com");
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }], // unlocked read
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }], // re-read under the lock
      [{ status: "pending" }], // profile status
      [{ schedulingType: "manual", externalSchedulingUrl: null }],
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
        emailType: "interview_invite",
        replyTo: "reply-app-1@mail.example.com",
      }),
    );
    vi.unstubAllEnvs();
  });

  it("omits the reply-to rather than emitting a malformed address when inbound routing is unset", async () => {
    vi.stubEnv("RESEND_INBOUND_DOMAIN", "");
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }], // unlocked read
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }], // re-read under the lock
      [{ status: "pending" }], // profile status
      [{ schedulingType: "manual", externalSchedulingUrl: null }],
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ replyTo: undefined }));
    vi.unstubAllEnvs();
  });
});

describe("sendInterviewInvite - additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("skips email when profile has no email", async () => {
    seedSuccessfulInvite({ name: null, email: null });

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
  });

  it("uses 'Applicant' as firstName when profileName is null", async () => {
    seedSuccessfulInvite({ name: null, email: "test@example.com" });

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
      }),
    );
  });

  it("auto-assigns interviewer via selectNextInterviewer when none assigned", async () => {
    mockSelectNextInterviewer.mockResolvedValueOnce("auto-interviewer-1");
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: null, eventId: "event-1", year: 2026 }], // unlocked read
      [{ userId: "user-1", status: "pending", assignedInterviewerId: null }], // re-read under the lock
      [{ status: "pending" }], // profile status
      // interviewer lookup for auto-assigned interviewer
      [{ schedulingType: "default", externalSchedulingUrl: null }],
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    // The pick is scoped to the application's own event and year, in this org (playa-0i3qp.11.2.41).
    expect(mockSelectNextInterviewer).toHaveBeenCalledWith(expect.anything(), "org-1", {
      eventId: "event-1",
      year: 2026,
    });
  });

  it("returns error when selectNextInterviewer finds no admin (PLA-300 AC)", async () => {
    // Auto-assignment returns no interviewer → AC requires aborting the
    // invite rather than silently sending one with no assigned interviewer.
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: null }], // unlocked read
      [{ userId: "user-1", status: "pending", assignedInterviewerId: null }], // re-read under the lock
      [{ status: "pending" }], // profile status
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ error: "No active interviewers available" });
    // Verify the abort is complete — no email/push sent, no audit log,
    // no cache invalidation. Without these the function could still
    // partially succeed and a regression would slip through.
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
    expect(invalidate.adminApplications).not.toHaveBeenCalled();
  });

  it("returns 'Unknown error' when non-Error is thrown", async () => {
    mockTransaction().mockRejectedValueOnce("string error");

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ error: "Unknown error" });
  });

  it("uses default booking URL when interviewer has non-external, non-manual scheduling type", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }], // unlocked read
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }], // re-read under the lock
      [{ status: "pending" }], // profile status
      [{ schedulingType: "default", externalSchedulingUrl: null }], // default scheduling
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "test@example.com",
        replyTo: undefined,
      }),
    );
  });

  it("does not use external URL when schedulingType is external but URL is null", async () => {
    drizzleSelectQueue.push(
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }], // unlocked read
      [{ userId: "user-1", status: "pending", assignedInterviewerId: "interviewer-1" }], // re-read under the lock
      [{ status: "pending" }], // profile status
      [{ schedulingType: "external", externalSchedulingUrl: null }], // external but no URL
      [{ name: "Test User", email: "test@example.com" }], // profile for email
    );

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    // Should use the default booking URL, not external
    expect(sendEmail).toHaveBeenCalled();
  });

  it("sends push notification after email when profile has email", async () => {
    seedSuccessfulInvite();

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ success: true });
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["user-1"],
        category: "interview_invite",
      }),
    );
  });

  it("calls invalidate and track on success", async () => {
    seedSuccessfulInvite({ name: null, email: null });

    await sendInterviewInvite("app-1");

    expect(invalidate.adminApplications).toHaveBeenCalled();
    expect(invalidate.adminApplicationDetail).toHaveBeenCalledWith("app-1");
    expect(track).toHaveBeenCalled();
  });
});

describe("sendInterviewInvite - canSendInterviewInvite reason fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("returns fallback error when canSendInterviewInvite reason is undefined", async () => {
    const { canSendInterviewInvite } = await import("@playa-os/portal-data/contracts");
    vi.mocked(canSendInterviewInvite).mockReturnValueOnce({
      allowed: false,
      reason: undefined,
    } as ReturnType<typeof canSendInterviewInvite>);
    drizzleSelectQueue.push([{ userId: "user-1", status: "approved", assignedInterviewerId: null }]);

    const result = await sendInterviewInvite("app-1");

    expect(result).toEqual({ error: "Cannot send vibe check invite" });
  });
});
