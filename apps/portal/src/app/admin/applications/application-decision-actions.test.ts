import { beforeEach, describe, expect, it, vi } from "vitest";

// Side-effect import first: register vi.mock factories before ./actions loads.
import "./actions.test-harness";

import { track } from "@playa-os/portal-data/analytics";
import { sendBrevoEvent } from "@playa-os/portal-data/analytics/destinations/brevo";
import { sendEmail } from "@playa-os/portal-data/email/client";
import { hasCampaignsIntegration } from "@playa-os/portal-data/email/providers/campaigns";
import { ApplicationStatusEmail } from "@playa-os/portal-data/email/templates/application-status";
import { sendPush } from "@playa-os/portal-data/notifications/push";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";

import { approveApplication, markInterviewComplete, rejectApplication, waitlistApplication } from "./actions";
import {
  drizzleSelectQueue,
  mockCapacity,
  mockCrowdedSync,
  mockTransition,
  okTransition,
  resetDrizzleMock,
} from "./actions.test-harness";

describe("approveApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockCapacity.getApplicationCapacityForOrg.mockResolvedValue({ atCapacity: false, current: 0, limit: 0 });
    mockTransition.mockResolvedValue(okTransition({ status: "approved" }));
  });

  it("delegates to transitionApplicationForOrg and returns success", async () => {
    const result = await approveApplication("app-1");
    expect(result).toEqual({ success: true });
    expect(mockTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        applicationId: "app-1",
        to: "approved",
        actorProfileId: "admin-user",
        notify: false,
      }),
    );
  });

  it("surfaces capacity failures with capacityReached", async () => {
    mockTransition.mockResolvedValueOnce({ ok: false, code: "capacity", error: "Camp is full" });
    const result = await approveApplication("app-1");
    expect(result).toEqual({ error: "Camp is full", capacityReached: true });
  });

  it("surfaces other transition failures", async () => {
    mockTransition.mockResolvedValueOnce({ ok: false, code: "not_found", error: "Application not found" });
    const result = await approveApplication("app-1");
    expect(result).toEqual({ error: "Application not found" });
  });

  it.each([
    ["approveApplication", () => approveApplication("app-1")],
    ["rejectApplication", () => rejectApplication("app-1", "No")],
    ["waitlistApplication", () => waitlistApplication("app-1")],
    ["markInterviewComplete", () => markInterviewComplete("app-1")],
  ] as const)("%s refuses an archived event's application with EVENT_READ_ONLY", async (_name, run) => {
    // Arrange
    mockTransition.mockReset().mockResolvedValue({
      ok: false,
      code: "event_read_only",
      error: "This event is archived and read-only",
    });

    // Act
    const result = await run();

    // Assert
    expect(result).toEqual({ error: "This event is archived and read-only", code: "EVENT_READ_ONLY" });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
    expect(invalidate.adminApplications).not.toHaveBeenCalled();
  });

  it("refuses an approval into a full event with code event_full and notifies no one (playa-0i3qp.11.59)", async () => {
    // Arrange
    const full =
      "This event is full. Free a confirmed seat, raise the event's capacity, or add them to the event waitlist.";
    mockTransition.mockReset().mockResolvedValue({ ok: false, code: "event_full", error: full });

    // Act
    const result = await approveApplication("app-1");

    // Assert
    expect(result).toEqual({ error: full, code: "event_full" });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
    expect(invalidate.adminApplications).not.toHaveBeenCalled();
  });

  it("sends approval email and push when profile has email", async () => {
    const result = await approveApplication("app-1");
    expect(result).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "test@example.com", emailType: "application_approved" }),
    );
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: ["user-1"], category: "application_approved" }),
    );
  });

  it("skips email and brevo when profile has no email", async () => {
    mockTransition.mockResolvedValueOnce(okTransition({ profileName: null, profileEmail: null }));
    const result = await approveApplication("app-1");
    expect(result).toEqual({ success: true });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
    expect(sendBrevoEvent).not.toHaveBeenCalled();
  });

  it("sends brevo event when campaigns integration is active", async () => {
    vi.mocked(hasCampaignsIntegration).mockResolvedValueOnce(true);
    await approveApplication("app-1");
    expect(sendBrevoEvent).toHaveBeenCalledWith("test@example.com", "member_approved");
  });

  it("calls invalidate and track on success", async () => {
    await approveApplication("app-1");
    expect(invalidate.adminApplications).toHaveBeenCalled();
    expect(invalidate.adminApplicationDetail).toHaveBeenCalledWith("app-1");
    expect(track).toHaveBeenCalled();
  });

  it("returns capacityReached when the transition reports a capacity failure", async () => {
    // Both capacity gates (soft CAMP_CAPACITY and the members plan limit) now run
    // inside transitionApplicationForOrg under the org row lock, so the action
    // sees them as code === "capacity" rather than pre-checking them itself.
    mockTransition.mockResolvedValueOnce({
      ok: false,
      code: "capacity",
      error: "Camp is at capacity (10/10). Consider waitlisting instead.",
    });
    const result = await approveApplication("app-1");
    expect(result).toMatchObject({
      capacityReached: true,
      error: "Camp is at capacity (10/10). Consider waitlisting instead.",
    });
  });

  it("syncs the approved member to Crowded before sending the payment email", async () => {
    drizzleSelectQueue.push(
      [
        {
          financialProvider: "crowded",
          crowdedChapterId: "chapter-1",
          crowdedStatus: "active",
        },
      ],
      [{ crowdedContactId: "crowded-contact-1" }],
    );

    const callOrder: string[] = [];
    mockCrowdedSync.mockImplementation(async () => {
      callOrder.push("crowded_sync");
    });
    vi.mocked(sendEmail).mockImplementation(async () => {
      callOrder.push("approval_email");
      return { success: true };
    });

    await approveApplication("app-1");

    expect(mockCrowdedSync).toHaveBeenCalledWith({
      orgId: "org-1",
      chapterId: "chapter-1",
      profileIds: ["user-1"],
    });
    expect(callOrder).toEqual(["crowded_sync", "approval_email"]);
  });

  it("includes the payment link when Crowded contact sync linked crowded_contact_id", async () => {
    drizzleSelectQueue.push(
      [
        {
          financialProvider: "crowded",
          crowdedChapterId: "chapter-1",
          crowdedStatus: "active",
        },
      ],
      [{ crowdedContactId: "crowded-contact-1" }],
    );

    await approveApplication("app-1");

    const emailProps = vi.mocked(ApplicationStatusEmail).mock.calls.at(-1)?.[0] as {
      paymentLink?: string;
    };
    expect(emailProps?.paymentLink).toBe("https://test-camp.playaos.app/member/pay-dues");
    expect(sendEmail).toHaveBeenCalled();
  });

  it("withholds the payment link when Crowded contact sync did not link crowded_contact_id", async () => {
    drizzleSelectQueue.push(
      [
        {
          financialProvider: "crowded",
          crowdedChapterId: "chapter-1",
          crowdedStatus: "active",
        },
      ],
      [{ crowdedContactId: null }],
    );

    await approveApplication("app-1");

    expect(logWarning).toHaveBeenCalledWith(
      "Crowded contact sync incomplete — withholding payment link from approval email",
      expect.objectContaining({
        action: "approval.crowded_sync_pending",
        extra: expect.objectContaining({ profileId: "user-1", orgId: "org-1", applicationId: "app-1" }),
      }),
    );
    const emailProps = vi.mocked(ApplicationStatusEmail).mock.calls.at(-1)?.[0] as { paymentLink?: string };
    expect(emailProps?.paymentLink).toBeUndefined();
  });

  it("still sends the approval email (without payment link) when the readiness check throws", async () => {
    // The org lookup rejects — the approval is already committed by this point, so the
    // action must fall back to the no-payment-link email rather than crash.
    drizzleSelectQueue.push(new Error("db timeout"));

    await approveApplication("app-1");

    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        action: "approval.crowded_sync_verify",
        extra: expect.objectContaining({ profileId: "user-1", orgId: "org-1" }),
      }),
    );
    expect(sendEmail).toHaveBeenCalled();
    const emailProps = vi.mocked(ApplicationStatusEmail).mock.calls.at(-1)?.[0] as { paymentLink?: string };
    expect(emailProps?.paymentLink).toBeUndefined();
  });

  it("includes the payment link when Crowded sync throws but crowded_contact_id was already linked", async () => {
    drizzleSelectQueue.push(
      [
        {
          financialProvider: "crowded",
          crowdedChapterId: "chapter-1",
          crowdedStatus: "active",
        },
      ],
      [{ crowdedContactId: "crowded-contact-1" }],
    );
    mockCrowdedSync.mockRejectedValueOnce(new Error("Crowded API unavailable"));

    await approveApplication("app-1");

    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        action: "approval.crowded_sync",
        extra: expect.objectContaining({ profileId: "user-1", orgId: "org-1" }),
      }),
    );
    const emailProps = vi.mocked(ApplicationStatusEmail).mock.calls.at(-1)?.[0] as { paymentLink?: string };
    expect(emailProps?.paymentLink).toBe("https://test-camp.playaos.app/member/pay-dues");
    expect(sendEmail).toHaveBeenCalled();
  });

  it("withholds the payment link when Crowded sync throws and crowded_contact_id is still null", async () => {
    drizzleSelectQueue.push(
      [
        {
          financialProvider: "crowded",
          crowdedChapterId: "chapter-1",
          crowdedStatus: "active",
        },
      ],
      [{ crowdedContactId: null }],
    );
    mockCrowdedSync.mockRejectedValueOnce(new Error("Crowded API unavailable"));

    await approveApplication("app-1");

    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "approval.crowded_sync" }),
    );
    expect(logWarning).toHaveBeenCalledWith(
      "Crowded contact sync incomplete — withholding payment link from approval email",
      expect.objectContaining({ action: "approval.crowded_sync_pending" }),
    );
    const emailProps = vi.mocked(ApplicationStatusEmail).mock.calls.at(-1)?.[0] as { paymentLink?: string };
    expect(emailProps?.paymentLink).toBeUndefined();
    expect(sendEmail).toHaveBeenCalled();
  });

  it("skips Crowded sync when crowdedStatus is not active", async () => {
    drizzleSelectQueue.push([
      {
        financialProvider: "crowded",
        crowdedChapterId: "chapter-1",
        crowdedStatus: "pending",
      },
    ]);

    await approveApplication("app-1");

    expect(mockCrowdedSync).not.toHaveBeenCalled();
    const emailProps = vi.mocked(ApplicationStatusEmail).mock.calls.at(-1)?.[0] as { paymentLink?: string };
    expect(emailProps?.paymentLink).toBe("https://test-camp.playaos.app/member/pay-dues");
  });
});

describe("rejectApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransition.mockResolvedValue(okTransition({ status: "rejected", previousStatus: "interviewed" }));
  });

  it("delegates rejection with reason", async () => {
    const result = await rejectApplication("app-1", "not a fit");
    expect(result).toEqual({ success: true });
    expect(mockTransition).toHaveBeenCalledWith(
      expect.objectContaining({ to: "rejected", reason: "not a fit", notify: false }),
    );
  });

  it("returns transition errors", async () => {
    mockTransition.mockResolvedValueOnce({ ok: false, code: "invalid_transition", error: "nope" });
    expect(await rejectApplication("app-1", "x")).toEqual({ error: "nope" });
  });

  it("sends rejection email when profile has email", async () => {
    await rejectApplication("app-1", "x");
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ emailType: "application_rejected" }));
  });
});

describe("waitlistApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransition.mockResolvedValue(okTransition({ status: "waitlisted" }));
  });

  it("delegates waitlist with optional reason", async () => {
    const result = await waitlistApplication("app-1", "full");
    expect(result).toEqual({ success: true });
    expect(mockTransition).toHaveBeenCalledWith(
      expect.objectContaining({ to: "waitlisted", reason: "full", notify: false }),
    );
  });

  it("sends waitlist email when profile has email", async () => {
    await waitlistApplication("app-1");
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ emailType: "application_waitlisted" }));
  });
});

describe("markInterviewComplete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockTransition.mockResolvedValue(okTransition({ status: "interviewed" }));
  });

  it("delegates to transition and invalidates", async () => {
    const result = await markInterviewComplete("app-1");
    expect(result).toEqual({ success: true });
    expect(mockTransition).toHaveBeenCalledWith(expect.objectContaining({ to: "interviewed", notify: false }));
    expect(invalidate.adminApplications).toHaveBeenCalled();
  });

  it("returns transition errors", async () => {
    mockTransition.mockResolvedValueOnce({ ok: false, code: "invalid_transition", error: "bad" });
    expect(await markInterviewComplete("app-1")).toEqual({ error: "bad" });
  });
});
