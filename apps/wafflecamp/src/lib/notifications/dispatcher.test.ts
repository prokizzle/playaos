import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockTrack,
  mockSendBulkEmails,
  mockSendEmail,
  mockSendPush,
  mockGetEmailSendProps,
  mockFetchEmailBaseContent,
  mockFetchEmailTemplateContent,
  mockInterpolateTemplateContent,
  mockInterpolateVariables,
  mockWithUnsubscribeUrl,
  mockLogError,
} = vi.hoisted(() => ({
  mockTrack: vi.fn(),
  mockSendBulkEmails: vi.fn(),
  mockSendEmail: vi.fn(),
  mockSendPush: vi.fn(),
  mockGetEmailSendProps: vi.fn(),
  mockFetchEmailBaseContent: vi.fn(),
  mockFetchEmailTemplateContent: vi.fn(),
  mockInterpolateTemplateContent: vi.fn(),
  mockInterpolateVariables: vi.fn(),
  mockWithUnsubscribeUrl: vi.fn(),
  mockLogError: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    INTERVIEW_INVITE_SENT: "Interview Invite Sent",
    APPLICATION_APPROVED: "Application Approved",
  },
  track: (...args: unknown[]) => mockTrack(...args),
}));

vi.mock("@/lib/email/client", () => ({
  sendBulkEmails: (...args: unknown[]) => mockSendBulkEmails(...args),
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@/lib/notifications/push", () => ({
  sendPush: (...args: unknown[]) => mockSendPush(...args),
}));

vi.mock("@/lib/storyblok/email-content", () => ({
  getEmailSendProps: (...args: unknown[]) => mockGetEmailSendProps(...args),
  fetchEmailBaseContent: (...args: unknown[]) => mockFetchEmailBaseContent(...args),
  fetchEmailTemplateContent: (...args: unknown[]) => mockFetchEmailTemplateContent(...args),
  interpolateTemplateContent: (...args: unknown[]) => mockInterpolateTemplateContent(...args),
  interpolateVariables: (...args: unknown[]) => mockInterpolateVariables(...args),
}));

vi.mock("@/lib/email/unsubscribe", () => ({
  withUnsubscribeUrl: (...args: unknown[]) => mockWithUnsubscribeUrl(...args),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
}));

vi.mock("@/lib/email/templates/application-status", () => ({
  ApplicationStatusEmail: (props: unknown) => ({ template: "application-status", props }),
}));
vi.mock("@/lib/email/templates/chat-group-invitation", () => ({
  ChatGroupInvitationEmail: (props: unknown) => ({ template: "chat-group", props }),
}));
vi.mock("@/lib/email/templates/interviewer-assigned", () => ({
  InterviewerAssignedEmail: (props: unknown) => ({ template: "interviewer-assigned", props }),
}));
vi.mock("@/lib/email/templates/payment-reminder", () => ({
  PaymentReminderEmail: (props: unknown) => ({ template: "payment-reminder", props }),
}));
vi.mock("@/lib/email/templates/shift-assignment-notification", () => ({
  ShiftAssignmentNotificationEmail: (props: unknown) => ({ template: "shift-assignment", props }),
}));

import { dispatchAdminNotification } from "./dispatcher";

describe("dispatchAdminNotification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendPush.mockResolvedValue(undefined);
    mockSendEmail.mockResolvedValue({ success: true });
    mockSendBulkEmails.mockResolvedValue({ succeeded: 1, failed: 0, total: 1 });
    mockGetEmailSendProps.mockResolvedValue({
      subject: "Subject",
      templateContent: null,
      baseContent: null,
    });
    mockFetchEmailBaseContent.mockResolvedValue({ footerText: "footer" });
    mockFetchEmailTemplateContent.mockResolvedValue({ subject: "Reminder {{amountOwed}}" });
    mockInterpolateTemplateContent.mockImplementation((template) => template);
    mockInterpolateVariables.mockImplementation((template: string) => template);
    mockWithUnsubscribeUrl.mockResolvedValue({ footerText: "footer-with-unsub" });
  });

  it("dispatches interview invite across analytics, push, and email", async () => {
    await dispatchAdminNotification({
      type: "application_interview_invite",
      payload: {
        actorUserId: "admin-1",
        applicationId: "app-1",
        userId: "user-1",
        profileEmail: "user@example.com",
        profileName: "Waffle Camper",
        bookingUrl: "https://book.example.com",
        isManualScheduling: true,
        emailReplyTo: "recruiting@example.com",
      },
    });

    expect(mockTrack).toHaveBeenCalled();
    expect(mockSendPush).toHaveBeenCalledWith(
      expect.objectContaining({ category: "interview_invite", userIds: ["user-1"] }),
    );
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "user@example.com",
        emailType: "interview_invite",
        templateId: "application_status_invite_manual",
      }),
    );
  });

  it("dispatches approved event via analytics, push, and email", async () => {
    await dispatchAdminNotification({
      type: "application_approved",
      payload: {
        actorUserId: "admin-2",
        applicationId: "app-2",
        userId: "user-2",
        profileEmail: "approved@example.com",
        profileName: "Approved Camper",
        paymentLink: "https://pay.example.com",
      },
    });

    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ templateId: "application_status_approved", emailType: "application_approved" }),
    );
    expect(mockTrack).toHaveBeenCalledWith("admin-2", "Application Approved", { applicationId: "app-2" });
  });

  it("dispatches approved event without email when profile email missing", async () => {
    await dispatchAdminNotification({
      type: "application_approved",
      payload: {
        actorUserId: "admin-2",
        applicationId: "app-2",
        userId: "user-2",
        profileEmail: null,
        profileName: "Approved Camper",
        paymentLink: "https://pay.example.com",
      },
    });

    expect(mockSendPush).toHaveBeenCalledWith(expect.objectContaining({ category: "application_approved" }));
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("dispatches rejected and waitlisted statuses", async () => {
    await dispatchAdminNotification({
      type: "application_rejected",
      payload: {
        actorUserId: "admin-3",
        applicationId: "app-3",
        userId: "user-3",
        profileEmail: "reject@example.com",
        profileName: "Rejected User",
      },
    });
    await dispatchAdminNotification({
      type: "application_waitlisted",
      payload: {
        actorUserId: "admin-4",
        applicationId: "app-4",
        userId: "user-4",
        profileEmail: "wait@example.com",
        profileName: "Wait User",
      },
    });

    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ templateId: "application_status_rejected", emailType: "application_rejected" }),
    );
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ templateId: "application_status_waitlisted", emailType: "application_waitlisted" }),
    );
    expect(mockSendPush).toHaveBeenCalledWith(expect.objectContaining({ category: "application_rejected" }));
    expect(mockSendPush).toHaveBeenCalledWith(expect.objectContaining({ category: "application_waitlisted" }));
  });

  it("dispatches interviewer assignment and shift assignment single", async () => {
    await dispatchAdminNotification({
      type: "interviewer_assigned",
      payload: {
        applicationId: "app-5",
        interviewerUserId: "int-1",
        interviewerEmail: "interviewer@example.com",
        interviewerFirstName: "Int",
        applicantName: "Applicant Name",
        applicationUrl: "https://portal.test/app-5",
      },
    });

    await dispatchAdminNotification({
      type: "shift_assigned_single",
      payload: {
        userId: "shift-user-1",
        email: "shift@example.com",
        firstName: "Shifty",
        shiftType: "Kitchen",
        shiftDateFormatted: "Jun 01",
        startTime: "08:00",
        endTime: "12:00",
        shiftId: "shift-1",
        portalUrl: "https://portal.test/member/shifts",
      },
    });

    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ emailType: "interviewer_assigned" }));
    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ emailType: "shift_assignment_notification" }));
    expect(mockSendPush).toHaveBeenCalledWith(expect.objectContaining({ category: "interviewer_assigned" }));
    expect(mockSendPush).toHaveBeenCalledWith(expect.objectContaining({ category: "shift_assignment_notification" }));
  });

  it("logs rejected channel failures from settled handlers", async () => {
    mockSendPush.mockRejectedValueOnce(new Error("push down"));

    await dispatchAdminNotification({
      type: "payment_nudge",
      payload: {
        memberId: "member-1",
        pushUserId: "member-1",
        email: "member@example.com",
        name: "Member One",
        balance: 42,
        paymentUrl: "https://pay.example.com",
      },
    });

    expect(mockLogError).toHaveBeenCalledWith(expect.any(Error), {
      action: "dispatchAdminNotification",
      extra: { eventType: "payment_nudge", channelIndex: 1 },
    });
  });

  it("dispatches payment_nudge email-only when push user id is missing", async () => {
    await dispatchAdminNotification({
      type: "payment_nudge",
      payload: {
        memberId: "member-2",
        pushUserId: null,
        email: "member2@example.com",
        name: "Member Two",
        balance: 10,
        paymentUrl: "https://pay.example.com",
      },
    });

    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ emailType: "payment_nudge" }));
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it("returns bulk shift publish counts", async () => {
    mockSendBulkEmails.mockResolvedValueOnce({ succeeded: 2, failed: 1, total: 3 });

    const result = await dispatchAdminNotification({
      type: "shift_assignments_published",
      payload: {
        emails: [
          {
            to: "one@example.com",
            subject: "s1",
            react: { template: "x" } as never,
            memberId: "m1",
            attachments: [],
          },
        ],
        pushUserIds: ["u-1", "u-2"],
      },
    });

    expect(result).toEqual({ succeeded: 2, failed: 1, total: 3 });
    expect(mockSendPush).toHaveBeenCalledTimes(2);
  });

  it("returns fallback bulk result and logs when bulk email rejects", async () => {
    mockSendBulkEmails.mockRejectedValueOnce(new Error("bulk failed"));

    const result = await dispatchAdminNotification({
      type: "shift_assignments_published",
      payload: {
        emails: [
          { to: "a@example.com", subject: "s", react: { template: "x" } as never, memberId: "m1", attachments: [] },
          { to: "b@example.com", subject: "s", react: { template: "x" } as never, memberId: "m2", attachments: [] },
        ],
        pushUserIds: [],
      },
    });

    expect(result).toEqual({ succeeded: 0, failed: 2, total: 2 });
    expect(mockLogError).toHaveBeenCalledWith(expect.any(Error), {
      action: "dispatchShiftAssignmentsPublished",
      extra: { channel: "email" },
    });
  });

  it("dispatches payment_nudge_bulk and chat_group_invites", async () => {
    const bulkResult = await dispatchAdminNotification({
      type: "payment_nudge_bulk",
      payload: {
        paymentUrl: "https://pay.example.com",
        members: [
          { user_id: "u-1", name: "Member One", email: "m1@example.com", amount_owed: 100, amount_paid: 25 },
          { user_id: "u-2", name: "Member Two", email: null, amount_owed: 200, amount_paid: 50 },
        ],
      },
    });

    expect(bulkResult).toEqual({ succeeded: 1, failed: 0, total: 1 });
    expect(mockWithUnsubscribeUrl).toHaveBeenCalled();
    expect(mockSendBulkEmails).toHaveBeenCalledWith(expect.any(Array), "payment_nudge");

    await dispatchAdminNotification({
      type: "chat_group_invites",
      payload: {
        sendEmail: true,
        sendPush: true,
        inviterName: "Admin",
        chatGroup: {
          id: "group-1",
          name: "Camp Chat",
          platform: "whatsapp",
          description: "General discussion",
          invite_link: "https://chat.example.com/invite",
        },
        members: [
          { id: "u-1", name: "Member One", email: "m1@example.com" },
          { id: "u-2", name: "Member Two", email: null },
        ],
      },
    });

    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ emailType: "chat_group_invitation" }));
    expect(mockSendPush).toHaveBeenCalledWith(
      expect.objectContaining({ category: "chat_group_invitation", userIds: ["u-1", "u-2"] }),
    );
  });

  it("uses fallback subject for payment_nudge_bulk when template subject is blank", async () => {
    mockFetchEmailTemplateContent.mockResolvedValueOnce({ subject: "   " });

    await dispatchAdminNotification({
      type: "payment_nudge_bulk",
      payload: {
        paymentUrl: "https://pay.example.com",
        members: [{ user_id: "u-1", name: "Bulk Member", email: "bulk@example.com", amount_owed: 80, amount_paid: 30 }],
      },
    });

    expect(mockInterpolateVariables).not.toHaveBeenCalled();
    expect(mockSendBulkEmails).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          subject: "Payment Reminder: $50.00 due",
        }),
      ],
      "payment_nudge",
    );
  });

  it("handles payment_nudge_bulk email failure with fallback counts", async () => {
    mockSendBulkEmails.mockRejectedValueOnce(new Error("bulk failure"));

    const result = await dispatchAdminNotification({
      type: "payment_nudge_bulk",
      payload: {
        paymentUrl: "https://pay.example.com",
        members: [{ user_id: "u-1", name: "Bulk Member", email: "bulk@example.com", amount_owed: 80, amount_paid: 30 }],
      },
    });

    expect(result).toEqual({ succeeded: 0, failed: 1, total: 1 });
    expect(mockLogError).toHaveBeenCalledWith(expect.any(Error), {
      action: "dispatchPaymentNudgeBulk",
      extra: { channel: "email" },
    });
  });

  it("dispatches chat group invites with unknown platform label and push-only mode", async () => {
    await dispatchAdminNotification({
      type: "chat_group_invites",
      payload: {
        sendEmail: false,
        sendPush: true,
        inviterName: "Admin",
        chatGroup: {
          id: "group-2",
          name: "Custom Platform Group",
          platform: "matrix",
          description: null,
          invite_link: "https://chat.example.com/matrix",
        },
        members: [{ id: "u-1", name: "Member One", email: "m1@example.com" }],
      },
    });

    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockSendPush).toHaveBeenCalledWith(
      expect.objectContaining({ category: "chat_group_invitation", userIds: ["u-1"] }),
    );
  });

  it("dispatches chat group invite emails with unknown platform label", async () => {
    await dispatchAdminNotification({
      type: "chat_group_invites",
      payload: {
        sendEmail: true,
        sendPush: false,
        inviterName: "Admin",
        chatGroup: {
          id: "group-3",
          name: "Matrix Group",
          platform: "matrix",
          description: null,
          invite_link: "https://chat.example.com/matrix",
        },
        members: [{ id: "u-1", name: "Member One", email: "m1@example.com" }],
      },
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "chat_group_invitation",
      expect.objectContaining({ platformLabel: "matrix" }),
      expect.any(Object),
    );
    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ emailType: "chat_group_invitation" }));
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it("does nothing for chat invites when channels disabled or no members", async () => {
    await dispatchAdminNotification({
      type: "chat_group_invites",
      payload: {
        sendEmail: false,
        sendPush: true,
        inviterName: "Admin",
        chatGroup: {
          id: "group-4",
          name: "Empty Group",
          platform: "whatsapp",
          description: "none",
          invite_link: "https://chat.example.com/empty",
        },
        members: [],
      },
    });

    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockSendPush).not.toHaveBeenCalled();
  });
});
