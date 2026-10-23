import React from "react";

import fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetEmailSendProps } = vi.hoisted(() => ({
  mockGetEmailSendProps: vi.fn(),
}));

vi.mock("@/lib/storyblok/email-content", () => ({
  getEmailSendProps: (...args: unknown[]) => mockGetEmailSendProps(...args),
}));

vi.mock("@/lib/email/templates/application-status", () => ({
  ApplicationStatusEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/chat-group-invitation", () => ({
  ChatGroupInvitationEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/application-message", () => ({
  ApplicationMessage: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/application-received", () => ({
  ApplicationReceivedEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/broadcast", () => ({
  BroadcastEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/bulk-import-welcome", () => ({
  BulkImportWelcomeEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/document-reminder", () => ({
  DocumentReminderEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/donation-thanks", () => ({
  DonationThanksEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/interview-cancellation", () => ({
  InterviewCancellationEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/interview-confirmation", () => ({
  InterviewConfirmationEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/interview-reply-forward", () => ({
  InterviewReplyForwardEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/interviewer-assigned", () => ({
  InterviewerAssignedEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/kitchen-briefing", () => ({
  KitchenBriefingEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/new-applicant-notification", () => ({
  NewApplicantNotificationEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/payment-confirmation", () => ({
  PaymentConfirmationEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/payment-reminder", () => ({
  PaymentReminderEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/shift-assignment-notification", () => ({
  ShiftAssignmentNotificationEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/shift-reminder", () => ({
  ShiftReminderEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/support-request", () => ({
  SupportRequestEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

vi.mock("@/lib/email/templates/travel-date-nudge", () => ({
  TravelDateNudgeEmail: (props: Record<string, unknown>) => React.createElement("div", props),
}));

import { EMAIL_TYPES } from "@/lib/contracts/emails";
import { isRetryable, rerenderEmail } from "@/lib/email/retry-registry";
import {
  getNonRetryableTemplateReason,
  NON_RETRYABLE_TEMPLATE_IDS,
  RETRYABLE_TEMPLATE_IDS,
} from "@/lib/email/retry-template-ids";

describe("retry-registry interview invite compatibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEmailSendProps.mockResolvedValue({
      subject: "Invite",
      templateContent: null,
      baseContent: {
        logoImage: "https://example.com/logo.png",
        logoText: "Waffles & House",
        footerText: "Footer",
        footerUrl: "https://wafflecamp.com",
        footerUrlText: "wafflecamp.com",
        noreplyText: "No reply",
        contactEmail: "info@wafflecamp.com",
      },
    });
  });

  it("keeps application_status_invite on standard template even if replyToSchedule is true", async () => {
    await rerenderEmail("application_status_invite", {
      firstName: "Alex",
      interviewLink: "https://example.com/book",
      replyToSchedule: true,
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_invite",
      {
        firstName: "Alex",
        interviewLink: "https://example.com/book",
      },
      { defaultSubject: "Let's Chat! Interview Invite for Waffles & House" },
    );
  });

  it("uses manual template for application_status_invite_manual", async () => {
    await rerenderEmail("application_status_invite_manual", {
      firstName: "Jordan",
      interviewLink: "https://example.com/book",
      replyToSchedule: false,
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_invite_manual",
      { firstName: "Jordan" },
      { defaultSubject: "Let's Chat! Interview Invite for Waffles & House" },
    );
  });

  it("keeps legacy interview_invite behavior based on replyToSchedule variable", async () => {
    await rerenderEmail("interview_invite", {
      firstName: "Taylor",
      replyToSchedule: true,
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_invite_manual",
      { firstName: "Taylor" },
      { defaultSubject: "Let's Chat! Interview Invite for Waffles & House" },
    );
  });

  it("maps legacy interview_invite to standard template when replyToSchedule is false", async () => {
    await rerenderEmail("interview_invite", {
      firstName: "Casey",
      replyToSchedule: false,
      interviewLink: "https://example.com/book",
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_invite",
      {
        firstName: "Casey",
        interviewLink: "https://example.com/book",
      },
      { defaultSubject: "Let's Chat! Interview Invite for Waffles & House" },
    );
  });

  it("maps legacy interview_invite to manual template when replyToSchedule is serialized as string", async () => {
    await rerenderEmail("interview_invite", {
      firstName: "Morgan",
      replyToSchedule: "true",
      interviewLink: "https://example.com/book",
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_invite_manual",
      { firstName: "Morgan" },
      { defaultSubject: "Let's Chat! Interview Invite for Waffles & House" },
    );
  });
});

describe("isRetryable", () => {
  it("returns true for every registered retry template ID", () => {
    for (const templateId of RETRYABLE_TEMPLATE_IDS) {
      expect(isRetryable(templateId)).toBe(true);
    }
  });

  it("returns false for unknown IDs, nullish values, and prototype keys", () => {
    expect(isRetryable("unknown_template_id")).toBe(false);
    expect(isRetryable(null)).toBe(false);
    expect(isRetryable(undefined)).toBe(false);
    expect(isRetryable("__proto__")).toBe(false);
    expect(isRetryable("toString")).toBe(false);
  });

  it("tracks every email type as retryable or explicitly unsupported", () => {
    const trackedTemplateIds = new Set([...RETRYABLE_TEMPLATE_IDS, ...Object.keys(NON_RETRYABLE_TEMPLATE_IDS)]);
    const missing = EMAIL_TYPES.filter((emailType) => !trackedTemplateIds.has(emailType));

    expect(missing).toEqual([]);
  });

  it("returns explicit retry gap reasons for known non-retryable template IDs", () => {
    expect(getNonRetryableTemplateReason("payment_nudge")).toContain("Bulk payment nudges");
    expect(getNonRetryableTemplateReason("unknown_template_id")).toBe(
      "No retry renderer is registered for this template ID.",
    );
    expect(getNonRetryableTemplateReason(null)).toBe("Missing template ID.");
  });
});

describe("rerenderEmail — application_status_approved", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEmailSendProps.mockResolvedValue({
      subject: "Welcome to Waffles & House",
      templateContent: null,
      baseContent: {
        logoImage: "https://example.com/logo.png",
        logoText: "Waffles & House",
        footerText: "Footer",
        footerUrl: "https://wafflecamp.com",
        footerUrlText: "wafflecamp.com",
        noreplyText: "No reply",
        contactEmail: "info@wafflecamp.com",
      },
    });
  });

  it("calls getEmailSendProps with correct args and returns subject+react", async () => {
    const result = await rerenderEmail("application_status_approved", {
      firstName: "Alice",
      paymentLink: "https://pay.example.com",
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_approved",
      { firstName: "Alice", paymentLink: "https://pay.example.com" },
      { defaultSubject: "Welcome to Waffles & House" },
    );
    expect(result.subject).toBe("Welcome to Waffles & House");
    expect(result.react).toBeDefined();
  });

  it("falls back to 'Camper' for missing firstName and empty string for missing paymentLink", async () => {
    await rerenderEmail("application_status_approved", {});

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_approved",
      { firstName: "Camper", paymentLink: "" },
      { defaultSubject: "Welcome to Waffles & House" },
    );
  });
});

describe("rerenderEmail — application_status_rejected", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEmailSendProps.mockResolvedValue({
      subject: "Update regarding your Waffles & House application",
      templateContent: null,
      baseContent: {
        logoImage: "https://example.com/logo.png",
        logoText: "Waffles & House",
        footerText: "Footer",
        footerUrl: "https://wafflecamp.com",
        footerUrlText: "wafflecamp.com",
        noreplyText: "No reply",
        contactEmail: "info@wafflecamp.com",
      },
    });
  });

  it("calls getEmailSendProps with correct args", async () => {
    await rerenderEmail("application_status_rejected", { firstName: "Bob" });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_rejected",
      { firstName: "Bob" },
      { defaultSubject: "Update regarding your Waffles & House application" },
    );
  });

  it("falls back to 'Applicant' for missing firstName", async () => {
    await rerenderEmail("application_status_rejected", {});

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_rejected",
      { firstName: "Applicant" },
      { defaultSubject: "Update regarding your Waffles & House application" },
    );
  });
});

describe("rerenderEmail — application_status_waitlisted", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEmailSendProps.mockResolvedValue({
      subject: "You're on the Waffles & House waitlist",
      templateContent: null,
      baseContent: {
        logoImage: "https://example.com/logo.png",
        logoText: "Waffles & House",
        footerText: "Footer",
        footerUrl: "https://wafflecamp.com",
        footerUrlText: "wafflecamp.com",
        noreplyText: "No reply",
        contactEmail: "info@wafflecamp.com",
      },
    });
  });

  it("calls getEmailSendProps with correct args", async () => {
    await rerenderEmail("application_status_waitlisted", { firstName: "Carol" });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_waitlisted",
      { firstName: "Carol" },
      { defaultSubject: "You're on the Waffles & House waitlist" },
    );
  });

  it("falls back to 'Applicant' for missing firstName", async () => {
    await rerenderEmail("application_status_waitlisted", {});

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_waitlisted",
      { firstName: "Applicant" },
      { defaultSubject: "You're on the Waffles & House waitlist" },
    );
  });
});

describe("rerenderEmail — interviewer_assigned", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEmailSendProps.mockResolvedValue({
      subject: "Interview Assignment: Alice Smith",
      templateContent: null,
      baseContent: {
        logoImage: "https://example.com/logo.png",
        logoText: "Waffles & House",
        footerText: "Footer",
        footerUrl: "https://wafflecamp.com",
        footerUrlText: "wafflecamp.com",
        noreplyText: "No reply",
        contactEmail: "info@wafflecamp.com",
      },
    });
  });

  it("calls getEmailSendProps with correct args including dynamic defaultSubject", async () => {
    await rerenderEmail("interviewer_assigned", {
      interviewerFirstName: "Dan",
      applicantName: "Alice Smith",
      applicationUrl: "https://app.example.com/applications/123",
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "interviewer_assigned",
      {
        interviewerFirstName: "Dan",
        applicantName: "Alice Smith",
        applicationUrl: "https://app.example.com/applications/123",
      },
      { defaultSubject: "Interview Assignment: Alice Smith" },
    );
  });

  it("falls back to empty strings for missing vars", async () => {
    await rerenderEmail("interviewer_assigned", {});

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "interviewer_assigned",
      { interviewerFirstName: "", applicantName: "", applicationUrl: "" },
      { defaultSubject: "Interview Assignment: " },
    );
  });
});

describe("rerenderEmail — shift_assignment_notification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEmailSendProps.mockResolvedValue({
      subject: "You've been assigned to a shift – Kitchen on 2026-07-04",
      templateContent: null,
      baseContent: {
        logoImage: "https://example.com/logo.png",
        logoText: "Waffles & House",
        footerText: "Footer",
        footerUrl: "https://wafflecamp.com",
        footerUrlText: "wafflecamp.com",
        noreplyText: "No reply",
        contactEmail: "info@wafflecamp.com",
      },
    });
  });

  it("calls getEmailSendProps with firstName+portalUrl and dynamic defaultSubject", async () => {
    await rerenderEmail("shift_assignment_notification", {
      firstName: "Eve",
      shiftType: "Kitchen",
      shiftDate: "2026-07-04",
      startTime: "08:00",
      endTime: "12:00",
      portalUrl: "https://wafflecamp.com/portal",
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "shift_assignment_notification",
      { firstName: "Eve", portalUrl: "https://wafflecamp.com/portal" },
      { defaultSubject: "You've been assigned to a shift – Kitchen on 2026-07-04" },
    );
  });

  it("falls back to empty strings for all missing vars", async () => {
    await rerenderEmail("shift_assignment_notification", {});

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "shift_assignment_notification",
      { firstName: "", portalUrl: "" },
      { defaultSubject: "You've been assigned to a shift –  on " },
    );
  });
});

describe("rerenderEmail — chat_group_invitation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEmailSendProps.mockResolvedValue({
      subject: "Join Waffles Crew on WhatsApp",
      templateContent: null,
      baseContent: {
        logoImage: "https://example.com/logo.png",
        logoText: "Waffles & House",
        footerText: "Footer",
        footerUrl: "https://wafflecamp.com",
        footerUrlText: "wafflecamp.com",
        noreplyText: "No reply",
        contactEmail: "info@wafflecamp.com",
      },
    });
  });

  it("calls getEmailSendProps with all vars and dynamic defaultSubject", async () => {
    await rerenderEmail("chat_group_invitation", {
      firstName: "Fran",
      groupName: "Waffles Crew",
      platform: "whatsapp",
      platformLabel: "WhatsApp",
      description: "Our main group",
      inviteLink: "https://chat.whatsapp.com/abc123",
      invitedByName: "Dan Admin",
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "chat_group_invitation",
      {
        firstName: "Fran",
        groupName: "Waffles Crew",
        platform: "whatsapp",
        platformLabel: "WhatsApp",
        description: "Our main group",
        inviteLink: "https://chat.whatsapp.com/abc123",
        invitedByName: "Dan Admin",
      },
      { defaultSubject: "Join Waffles Crew on WhatsApp" },
    );
  });

  it("uses platform as platformLabel when platformLabel is missing", async () => {
    await rerenderEmail("chat_group_invitation", {
      firstName: "Fran",
      groupName: "Waffles Crew",
      platform: "slack",
      inviteLink: "https://slack.com/invite/abc",
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "chat_group_invitation",
      expect.objectContaining({
        platform: "slack",
        platformLabel: "slack",
      }),
      { defaultSubject: "Join Waffles Crew on slack" },
    );
  });

  it("omits optional description and invitedByName when not provided (sends empty string)", async () => {
    await rerenderEmail("chat_group_invitation", {
      firstName: "Fran",
      groupName: "Waffles Crew",
      platform: "slack",
      platformLabel: "Slack",
      inviteLink: "https://slack.com/invite/abc",
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "chat_group_invitation",
      expect.objectContaining({
        description: "",
        invitedByName: "",
      }),
      expect.any(Object),
    );
  });

  it("falls back to 'Camper' for missing firstName", async () => {
    await rerenderEmail("chat_group_invitation", {
      groupName: "Waffles Crew",
      platform: "slack",
      platformLabel: "Slack",
      inviteLink: "https://slack.com/invite/abc",
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "chat_group_invitation",
      expect.objectContaining({ firstName: "Camper" }),
      expect.any(Object),
    );
  });
});

describe("rerenderEmail validation and payment_reminder parsing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEmailSendProps.mockResolvedValue({
      subject: "Reminder",
      templateContent: null,
      baseContent: {
        logoImage: "https://example.com/logo.png",
        logoText: "Waffles & House",
        footerText: "Footer",
        footerUrl: "https://wafflecamp.com",
        footerUrlText: "wafflecamp.com",
        noreplyText: "No reply",
        contactEmail: "info@wafflecamp.com",
      },
    });
  });

  it("falls back to 'Applicant' for missing firstName in standard invite (line 32 ?? right side)", async () => {
    await rerenderEmail("application_status_invite", {
      interviewLink: "https://example.com/book",
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_invite",
      expect.objectContaining({ firstName: "Applicant" }),
      expect.any(Object),
    );
  });

  it("omits interviewLink from templateVars when not provided in standard invite (line 40 inner {} branch)", async () => {
    await rerenderEmail("application_status_invite", {
      firstName: "Sam",
      // no interviewLink → interviewLink is undefined → inner ternary false arm
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_invite",
      { firstName: "Sam" },
      expect.any(Object),
    );
  });

  it("falls back for all missing payment_reminder vars (lines 173, 174, 177 ?? right sides)", async () => {
    // omit firstName, amountOwed, dueDate — all fall back via ??
    await rerenderEmail("payment_reminder", {
      paymentUrl: "https://example.com/pay",
    });

    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "payment_reminder",
      { firstName: "", amountOwed: "0.00", dueDate: "ASAP", paymentUrl: "https://example.com/pay" },
      { defaultSubject: "Payment Reminder: $0.00 due" },
    );
  });

  it("throws for unknown template IDs", async () => {
    await expect(rerenderEmail("not_registered", {})).rejects.toThrow(
      'No retry renderer registered for template "not_registered"',
    );
  });

  it("defaults payment_reminder amountOwed to 0.00 for NaN or empty values", async () => {
    await rerenderEmail("payment_reminder", {
      firstName: "Avery",
      amountOwed: "not-a-number",
      dueDate: "2026-06-01",
      paymentUrl: "https://example.com/pay",
    });

    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "payment_reminder",
      {
        firstName: "Avery",
        amountOwed: "0.00",
        dueDate: "2026-06-01",
        paymentUrl: "https://example.com/pay",
      },
      { defaultSubject: "Payment Reminder: $0.00 due" },
    );

    await rerenderEmail("payment_reminder", {
      firstName: "Avery",
      amountOwed: "",
      dueDate: "2026-06-01",
      paymentUrl: "https://example.com/pay",
    });

    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "payment_reminder",
      {
        firstName: "Avery",
        amountOwed: "0.00",
        dueDate: "2026-06-01",
        paymentUrl: "https://example.com/pay",
      },
      { defaultSubject: "Payment Reminder: $0.00 due" },
    );
  });

  it("property: payment_reminder always formats numeric amount to two decimals", async () => {
    await fc.assert(
      fc.asyncProperty(fc.double({ noNaN: true, noDefaultInfinity: true }), async (amount) => {
        vi.clearAllMocks();
        mockGetEmailSendProps.mockResolvedValue({
          subject: "Reminder",
          templateContent: null,
          baseContent: {
            logoImage: "https://example.com/logo.png",
            logoText: "Waffles & House",
            footerText: "Footer",
            footerUrl: "https://wafflecamp.com",
            footerUrlText: "wafflecamp.com",
            noreplyText: "No reply",
            contactEmail: "info@wafflecamp.com",
          },
        });

        await rerenderEmail("payment_reminder", {
          firstName: "Avery",
          amountOwed: String(amount),
          dueDate: "2026-06-01",
          paymentUrl: "https://example.com/pay",
        });

        const expected = Number.parseFloat(String(amount)).toFixed(2);
        expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
          "payment_reminder",
          {
            firstName: "Avery",
            amountOwed: expected,
            dueDate: "2026-06-01",
            paymentUrl: "https://example.com/pay",
          },
          { defaultSubject: `Payment Reminder: $${expected} due` },
        );
      }),
      { numRuns: 20 },
    );
  });
});

describe("rerenderEmail interview invite property checks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEmailSendProps.mockResolvedValue({
      subject: "Invite",
      templateContent: null,
      baseContent: {
        logoImage: "https://example.com/logo.png",
        logoText: "Waffles & House",
        footerText: "Footer",
        footerUrl: "https://wafflecamp.com",
        footerUrlText: "wafflecamp.com",
        noreplyText: "No reply",
        contactEmail: "info@wafflecamp.com",
      },
    });
  });

  it("property: legacy interview_invite honors manual scheduling only for true-like values", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string(), async (replyToScheduleRaw) => {
        vi.clearAllMocks();
        mockGetEmailSendProps.mockResolvedValue({
          subject: "Invite",
          templateContent: null,
          baseContent: {
            logoImage: "https://example.com/logo.png",
            logoText: "Waffles & House",
            footerText: "Footer",
            footerUrl: "https://wafflecamp.com",
            footerUrlText: "wafflecamp.com",
            noreplyText: "No reply",
            contactEmail: "info@wafflecamp.com",
          },
        });

        await rerenderEmail("interview_invite", {
          firstName: "Taylor",
          interviewLink: "https://example.com/book",
          replyToSchedule: replyToScheduleRaw,
        });

        const isManual = replyToScheduleRaw.toLowerCase() === "true";
        expect(mockGetEmailSendProps).toHaveBeenCalledWith(
          isManual ? "application_status_invite_manual" : "application_status_invite",
          expect.any(Object),
          { defaultSubject: "Let's Chat! Interview Invite for Waffles & House" },
        );
      }),
      { numRuns: 20 },
    );
  });
});

describe("rerenderEmail template matrix coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEmailSendProps.mockResolvedValue({
      subject: "Subject from CMS",
      templateContent: null,
      baseContent: {
        logoImage: "https://example.com/logo.png",
        logoText: "Waffles & House",
        footerText: "Footer",
        footerUrl: "https://wafflecamp.com",
        footerUrlText: "wafflecamp.com",
        noreplyText: "No reply",
        contactEmail: "info@wafflecamp.com",
      },
    });
  });

  it("covers application_status templates approved/rejected/waitlisted", async () => {
    await rerenderEmail("application_status_approved", { firstName: "A", paymentLink: "https://pay" });
    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_approved",
      { firstName: "A", paymentLink: "https://pay" },
      { defaultSubject: "Welcome to Waffles & House" },
    );

    await rerenderEmail("application_status_rejected", { firstName: "B" });
    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_rejected",
      { firstName: "B" },
      { defaultSubject: "Update regarding your Waffles & House application" },
    );

    await rerenderEmail("application_status_waitlisted", { firstName: "C" });
    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_waitlisted",
      { firstName: "C" },
      { defaultSubject: "You're on the Waffles & House waitlist" },
    );
  });

  it("covers interviewer_assigned and shift_assignment_notification templates", async () => {
    await rerenderEmail("interviewer_assigned", {
      interviewerFirstName: "Ivy",
      applicantName: "Applicant Name",
      applicationUrl: "https://portal/app",
    });
    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "interviewer_assigned",
      { interviewerFirstName: "Ivy", applicantName: "Applicant Name", applicationUrl: "https://portal/app" },
      { defaultSubject: "Interview Assignment: Applicant Name" },
    );

    await rerenderEmail("shift_assignment_notification", {
      firstName: "Sam",
      shiftType: "Kitchen",
      shiftDate: "2026-08-28",
      startTime: "09:00",
      endTime: "12:00",
      portalUrl: "https://portal/shifts",
    });
    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "shift_assignment_notification",
      { firstName: "Sam", portalUrl: "https://portal/shifts" },
      { defaultSubject: "You've been assigned to a shift – Kitchen on 2026-08-28" },
    );
  });

  it("covers chat_group_invitation defaults and optional fields", async () => {
    await rerenderEmail("chat_group_invitation", {
      firstName: "Dana",
      groupName: "Waffles Camp Chat",
      platform: "whatsapp",
      platformLabel: "WhatsApp",
      inviteLink: "https://invite.link",
      description: "Camp coordination",
      invitedByName: "Alex",
    });
    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "chat_group_invitation",
      {
        firstName: "Dana",
        groupName: "Waffles Camp Chat",
        platform: "whatsapp",
        platformLabel: "WhatsApp",
        description: "Camp coordination",
        inviteLink: "https://invite.link",
        invitedByName: "Alex",
      },
      { defaultSubject: "Join Waffles Camp Chat on WhatsApp" },
    );
  });

  it("covers renderer fallbacks when stored template variables are missing", async () => {
    await rerenderEmail("application_status_invite", {});
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "application_status_invite",
      { firstName: "Applicant" },
      { defaultSubject: "Let's Chat! Interview Invite for Waffles & House" },
    );

    await rerenderEmail("application_status_approved", {});
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "application_status_approved",
      { firstName: "Camper", paymentLink: "" },
      { defaultSubject: "Welcome to Waffles & House" },
    );

    await rerenderEmail("application_status_rejected", {});
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "application_status_rejected",
      { firstName: "Applicant" },
      { defaultSubject: "Update regarding your Waffles & House application" },
    );

    await rerenderEmail("application_status_waitlisted", {});
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "application_status_waitlisted",
      { firstName: "Applicant" },
      { defaultSubject: "You're on the Waffles & House waitlist" },
    );

    await rerenderEmail("interviewer_assigned", {});
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "interviewer_assigned",
      { interviewerFirstName: "", applicantName: "", applicationUrl: "" },
      { defaultSubject: "Interview Assignment: " },
    );

    await rerenderEmail("shift_assignment_notification", {});
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "shift_assignment_notification",
      { firstName: "", portalUrl: "" },
      { defaultSubject: "You've been assigned to a shift –  on " },
    );

    await rerenderEmail("payment_reminder", {});
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "payment_reminder",
      { firstName: "", amountOwed: "0.00", dueDate: "ASAP", paymentUrl: "" },
      { defaultSubject: "Payment Reminder: $0.00 due" },
    );

    await rerenderEmail("chat_group_invitation", {});
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "chat_group_invitation",
      {
        firstName: "Camper",
        groupName: "",
        platform: "",
        platformLabel: "",
        description: "",
        inviteLink: "",
        invitedByName: "",
      },
      { defaultSubject: "Join  on " },
    );
  });
});

describe("rerenderEmail extended retry templates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetEmailSendProps.mockResolvedValue({
      subject: "Subject from CMS",
      templateContent: null,
      baseContent: {
        logoImage: "https://example.com/logo.png",
        logoText: "Waffles & House",
        footerText: "Footer",
        footerUrl: "https://wafflecamp.com",
        footerUrlText: "wafflecamp.com",
        noreplyText: "No reply",
        contactEmail: "info@wafflecamp.com",
      },
    });
  });

  it("covers application, applicant, document, donation, and briefing renderers", async () => {
    await rerenderEmail("application_received", { firstName: "Riley" });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "application_received",
      { firstName: "Riley" },
      { defaultSubject: "We received your application — Waffles & House" },
    );

    await rerenderEmail("new_applicant_notification", {
      applicantName: "Avery Applicant",
      applicantEmail: "avery@example.com",
      applicationsUrl: "https://admin/applications",
    });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "new_applicant_notification",
      {
        applicantName: "Avery Applicant",
        applicantEmail: "avery@example.com",
        applicationsUrl: "https://admin/applications",
      },
      { defaultSubject: "New application from Avery Applicant" },
    );

    await rerenderEmail("document_reminder_initial", {
      firstName: "Riley",
      documentName: "Waiver",
      deadline: "2026-08-01",
      signUrl: "https://sign",
    });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "document_reminder_initial",
      { firstName: "Riley", documentName: "Waiver", deadline: "2026-08-01", signUrl: "https://sign" },
      { defaultSubject: "Action Required: Sign Waiver" },
    );

    await rerenderEmail("document_reminder_overdue", { documentName: "" });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "document_reminder_overdue",
      { firstName: "", documentName: "", deadline: "", signUrl: "" },
      { defaultSubject: "Action Required: Sign document" },
    );

    await rerenderEmail("donation_thanks", { firstName: "Riley", amount: "not-a-number" });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "donation_thanks",
      { firstName: "Riley", amount: "$0.00" },
      { defaultSubject: "Thank you for your donation! - Waffles & House" },
    );

    await rerenderEmail("kitchen_briefing", { date: "2026-08-27", briefingContent: "Prep list" });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "kitchen_briefing",
      { date: "2026-08-27", briefingContent: "Prep list" },
      { defaultSubject: "Kitchen Prep Briefing - 2026-08-27" },
    );
  });

  it("covers interview confirmation and cancellation variants with defensive parsing", async () => {
    await rerenderEmail("interview_confirmation", {
      candidateName: "Casey",
      interviewerName: "Ivy",
      startsAt: "2026-08-01T18:30:00.000Z",
      timezone: "America/New_York",
      duration: "not-finite",
      isInterviewerCopy: "true",
    });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "interview_confirmation_interviewer",
      expect.objectContaining({
        candidateName: "Casey",
        interviewerName: "Ivy",
        interviewDate: expect.any(String),
        interviewTime: expect.any(String),
        timezone: "America/New_York",
        meetLink: "",
        duration: "30",
      }),
      { defaultSubject: "Interview Confirmed - Waffles & House" },
    );

    await rerenderEmail("interview_cancellation", {
      candidateName: "Casey",
      wasAt: "2026-08-01T18:30:00.000Z",
      isInterviewerCopy: true,
    });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "interview_cancellation_interviewer",
      {
        candidateName: "Casey",
        wasAtDate: expect.any(String),
        timezone: "America/Los_Angeles",
        rebookUrl: "",
      },
      { defaultSubject: "Interview Cancelled - Waffles & House" },
    );

    const forwarded = await rerenderEmail("interview_reply_forward", {
      fromEmail: "applicant@example.com",
      messageBody: "Thanks",
      subject: "Re: Interview",
    });
    expect(forwarded.subject).toBe("Re: Interview");
  });

  it("covers payment, broadcast, shift, travel, and application-message renderers", async () => {
    await rerenderEmail("payment_confirmation", {
      firstName: "Riley",
      amount: "42",
      isFullyPaid: "true",
      portalUrl: "https://portal",
    });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "payment_confirmation_full",
      { firstName: "Riley", amount: "$42.00", portalUrl: "https://portal" },
      { defaultSubject: "You're on the roster — Waffles & House" },
    );

    await rerenderEmail("broadcast", { firstName: "Riley", subject: "", body: "Hello" });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "broadcast",
      { firstName: "Riley", subject: "", body: "Hello" },
      { defaultSubject: "Message from Waffles & House" },
    );

    await rerenderEmail("bulk_import_welcome", { firstName: "Riley" });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "bulk_import_welcome",
      { firstName: "Riley" },
      { defaultSubject: "Welcome to the New Waffles & House Portal" },
    );

    await rerenderEmail("shift_reminder", {
      firstName: "Riley",
      shiftType: "Kitchen",
      shiftDate: "2026-08-27",
      startTime: "08:00",
      endTime: "12:00",
    });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "shift_reminder",
      {
        firstName: "Riley",
        shiftType: "Kitchen",
        shiftDate: "2026-08-27",
        startTime: "08:00",
        endTime: "12:00",
        location: "",
      },
      { defaultSubject: "Shift Reminder: Kitchen on 2026-08-27" },
    );

    await rerenderEmail("travel_date_nudge", {
      firstName: "Riley",
      profileUrl: "https://profile",
      missingArrival: "true",
      missingDeparture: true,
    });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "travel_date_nudge",
      { firstName: "Riley", profileUrl: "https://profile" },
      { defaultSubject: "Please confirm your travel dates for Burning Man" },
    );

    await rerenderEmail("application_message", { applicantName: "Riley", subject: "", body: "Message" });
    expect(mockGetEmailSendProps).toHaveBeenLastCalledWith(
      "application_message",
      { applicantName: "Riley", subject: "", body: "Message" },
      { defaultSubject: "Message from Waffles & House" },
    );
  });

  it("covers support request retry rendering without CMS content", async () => {
    const result = await rerenderEmail("support_request", {
      name: "Ada Lovelace",
      email: "ada@example.com",
      topic: "Other",
      message: "First line\nSecond line",
      device: "iPhone 15",
      appVersion: "1.2.3",
      submittedAt: "2026-05-11T03:00:00.000Z",
    });

    expect(result.subject).toBe("Support request: Other");
    expect(result.react.props).toEqual({
      name: "Ada Lovelace",
      email: "ada@example.com",
      topic: "Other",
      message: "First line\nSecond line",
      device: "iPhone 15",
      appVersion: "1.2.3",
      submittedAt: "2026-05-11T03:00:00.000Z",
    });
  });
});
