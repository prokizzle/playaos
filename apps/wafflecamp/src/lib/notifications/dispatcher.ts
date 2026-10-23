/**
 * Central entry for admin-triggered multi-channel notifications (email, push, analytics).
 * Server actions pass typed events; channels run in parallel with isolated failures (Promise.allSettled).
 */

import { EVENTS, track } from "@/lib/analytics";
import { sendBulkEmails, sendEmail } from "@/lib/email/client";
import { ApplicationStatusEmail } from "@/lib/email/templates/application-status";
import { ChatGroupInvitationEmail } from "@/lib/email/templates/chat-group-invitation";
import { InterviewerAssignedEmail } from "@/lib/email/templates/interviewer-assigned";
import { PaymentReminderEmail } from "@/lib/email/templates/payment-reminder";
import { ShiftAssignmentNotificationEmail } from "@/lib/email/templates/shift-assignment-notification";
import { withUnsubscribeUrl } from "@/lib/email/unsubscribe";
import { logError } from "@/lib/errors/logger";
import {
  deriveFirstName,
  formatCurrencyAmount,
  getPlatformLabel,
  shouldSendPaymentNudgePush,
} from "@/lib/notifications/dispatcher.selectors";
import { sendPush } from "@/lib/notifications/push";
import {
  fetchEmailBaseContent,
  fetchEmailTemplateContent,
  getEmailSendProps,
  interpolateTemplateContent,
  interpolateVariables,
} from "@/lib/storyblok/email-content";

// --- Event payloads (callers supply data already loaded from DB / transactions) ---

export interface ApplicationInterviewInvitePayload {
  actorUserId: string;
  applicationId: string;
  userId: string;
  /** Required — the invite email is the critical channel; callers validate it. */
  profileEmail: string;
  profileName: string | null;
  bookingUrl?: string;
  isManualScheduling: boolean;
  emailReplyTo?: string;
}

export interface ApplicationMemberStatusPayload {
  actorUserId: string;
  applicationId: string;
  userId: string;
  profileEmail: string | null;
  profileName: string | null;
}

export interface ApplicationApprovedPayload extends ApplicationMemberStatusPayload {
  paymentLink: string;
}

export interface InterviewerAssignedPayload {
  applicationId: string;
  interviewerUserId: string;
  interviewerEmail: string;
  interviewerFirstName: string;
  applicantName: string;
  applicationUrl: string;
}

export interface ShiftAssignedSinglePayload {
  userId: string;
  email: string;
  firstName: string;
  shiftType: string;
  shiftDateFormatted: string;
  startTime: string;
  endTime: string;
  shiftId: string;
  portalUrl: string;
}

export interface ShiftAssignmentsPublishedPayload {
  emails: Array<{
    to: string;
    subject: string;
    react: ReturnType<typeof ShiftAssignmentNotificationEmail>;
    memberId: string;
    attachments: Array<{ content: string; filename: string; contentType: string }>;
  }>;
  pushUserIds: string[];
}

export interface PaymentNudgePayload {
  /** Profile id for email `memberId`; omit when unknown. */
  memberId?: string;
  /** When set, a push is sent to this user; omit or null to skip push. */
  pushUserId?: string | null;
  email: string;
  name: string;
  balance: number;
  paymentUrl: string;
}

export interface PaymentNudgeMemberRow {
  user_id: string | null;
  name: string | null;
  email: string | null;
  amount_owed: number | null;
  amount_paid: number | null;
}

export interface ChatGroupInvitePayload {
  sendEmail: boolean;
  sendPush: boolean;
  chatGroup: {
    id: string;
    name: string;
    platform: string;
    description: string | null;
    invite_link: string;
  };
  inviterName: string;
  members: Array<{ id: string; name: string | null; email: string | null }>;
}

export type AdminNotificationEvent =
  | { type: "application_interview_invite"; payload: ApplicationInterviewInvitePayload }
  | { type: "application_approved"; payload: ApplicationApprovedPayload }
  | { type: "application_rejected"; payload: ApplicationMemberStatusPayload }
  | { type: "application_waitlisted"; payload: ApplicationMemberStatusPayload }
  | { type: "interviewer_assigned"; payload: InterviewerAssignedPayload }
  | { type: "shift_assigned_single"; payload: ShiftAssignedSinglePayload }
  | { type: "shift_assignments_published"; payload: ShiftAssignmentsPublishedPayload }
  | { type: "payment_nudge"; payload: PaymentNudgePayload }
  | { type: "payment_nudge_bulk"; payload: { members: PaymentNudgeMemberRow[]; paymentUrl: string } }
  | { type: "chat_group_invites"; payload: ChatGroupInvitePayload };

export type AdminNotificationBulkResult = { succeeded: number; failed: number; total: number };

async function settleChannels(eventType: string, tasks: Promise<unknown>[]): Promise<void> {
  const results = await Promise.allSettled(tasks);
  results.forEach((r, i) => {
    if (r.status === "rejected") {
      logError(r.reason, { action: "dispatchAdminNotification", extra: { eventType, channelIndex: i } });
    }
  });
}

/**
 * Dispatch all channels for a single admin notification event.
 * Best-effort side channels (push, analytics) don't throw; their failures are
 * logged. Exception: `application_interview_invite` throws if the applicant
 * invite email fails, so the caller can avoid marking the application
 * invite_sent without an email going out.
 */
export async function dispatchAdminNotification(
  event: AdminNotificationEvent,
): Promise<undefined | AdminNotificationBulkResult> {
  switch (event.type) {
    case "application_interview_invite":
      await dispatchInterviewInvite(event.payload);
      return undefined;
    case "application_approved":
      await dispatchApplicationApproved(event.payload);
      return undefined;
    case "application_rejected":
      await dispatchApplicationRejected(event.payload);
      return undefined;
    case "application_waitlisted":
      await dispatchApplicationWaitlisted(event.payload);
      return undefined;
    case "interviewer_assigned":
      await dispatchInterviewerAssigned(event.payload);
      return undefined;
    case "shift_assigned_single":
      await dispatchShiftAssignedSingle(event.payload);
      return undefined;
    case "shift_assignments_published":
      return dispatchShiftAssignmentsPublished(event.payload);
    case "payment_nudge":
      await dispatchPaymentNudge(event.payload);
      return undefined;
    case "payment_nudge_bulk":
      return dispatchPaymentNudgeBulk(event.payload);
    case "chat_group_invites":
      await dispatchChatGroupInvites(event.payload);
      return undefined;
  }
}

async function dispatchInterviewInvite(p: ApplicationInterviewInvitePayload): Promise<void> {
  // The applicant invite email is the CRITICAL channel: send it first and throw
  // on failure so callers never mark an application invite_sent without an email
  // actually going out. (sendEmail resolves {success:false} instead of throwing.)
  if (!p.profileEmail) {
    throw new Error("Cannot send interview invite: applicant has no email on file");
  }
  const firstName = deriveFirstName(p.profileName, "Applicant");
  const inviteTemplateId = p.isManualScheduling ? "application_status_invite_manual" : "application_status_invite";
  const inviteVars: Record<string, string> = { firstName };
  if (p.bookingUrl) inviteVars.interviewLink = p.bookingUrl;
  const inviteProps = await getEmailSendProps(inviteTemplateId, inviteVars, {
    defaultSubject: "Let's Chat! Interview Invite for Waffles & House",
  });
  const emailResult = await sendEmail({
    to: p.profileEmail,
    subject: inviteProps.subject,
    react: ApplicationStatusEmail({
      firstName,
      status: "invite_sent",
      interviewLink: p.bookingUrl,
      replyToSchedule: p.isManualScheduling,
      content: inviteProps.templateContent,
      baseContent: inviteProps.baseContent,
    }),
    memberId: p.userId,
    emailType: "interview_invite",
    replyTo: p.emailReplyTo,
    templateId: inviteTemplateId,
    templateVariables: { ...inviteVars, replyToSchedule: p.isManualScheduling },
  });
  if (!emailResult.success) {
    throw new Error(`Interview invite email failed: ${emailResult.error ?? "unknown error"}`);
  }

  // Best-effort side channels — log failures, don't fail the invite.
  await settleChannels("application_interview_invite", [
    Promise.resolve().then(() =>
      track(p.actorUserId, EVENTS.INTERVIEW_INVITE_SENT, { applicationId: p.applicationId }),
    ),
    sendPush({
      userIds: [p.userId],
      title: "Interview Invitation",
      body: "Schedule your Waffles & House interview",
      category: "interview_invite",
      data: { type: "application", id: p.applicationId },
    }),
  ]);
}

async function dispatchApplicationApproved(p: ApplicationApprovedPayload): Promise<void> {
  const tasks: Promise<unknown>[] = [
    Promise.resolve().then(() => track(p.actorUserId, EVENTS.APPLICATION_APPROVED, { applicationId: p.applicationId })),
    sendPush({
      userIds: [p.userId],
      title: "Application Approved!",
      body: "Welcome to Waffles & House!",
      category: "application_approved",
      data: { type: "application", id: p.applicationId },
    }),
  ];
  if (p.profileEmail) {
    const firstName = deriveFirstName(p.profileName, "Camper");
    tasks.push(
      (async () => {
        const approvedProps = await getEmailSendProps(
          "application_status_approved",
          { firstName, paymentLink: p.paymentLink },
          { defaultSubject: "Welcome to Waffles & House" },
        );
        await sendEmail({
          to: p.profileEmail as string,
          subject: approvedProps.subject,
          react: ApplicationStatusEmail({
            firstName,
            status: "approved",
            paymentLink: p.paymentLink,
            content: approvedProps.templateContent,
            baseContent: approvedProps.baseContent,
          }),
          memberId: p.userId,
          emailType: "application_approved",
          templateId: "application_status_approved",
          templateVariables: { firstName, paymentLink: p.paymentLink },
        });
      })(),
    );
  }
  await settleChannels("application_approved", tasks);
}

async function dispatchApplicationRejected(p: ApplicationMemberStatusPayload): Promise<void> {
  const tasks: Promise<unknown>[] = [
    Promise.resolve().then(() => track(p.actorUserId, EVENTS.APPLICATION_REJECTED, { applicationId: p.applicationId })),
    sendPush({
      userIds: [p.userId],
      title: "Application Update",
      body: "Your application status has been updated",
      category: "application_rejected",
      data: { type: "application", id: p.applicationId },
    }),
  ];
  if (p.profileEmail) {
    const firstName = deriveFirstName(p.profileName, "Applicant");
    tasks.push(
      (async () => {
        const rejectedProps = await getEmailSendProps(
          "application_status_rejected",
          { firstName },
          { defaultSubject: "Update regarding your Waffles & House application" },
        );
        await sendEmail({
          to: p.profileEmail as string,
          subject: rejectedProps.subject,
          react: ApplicationStatusEmail({
            firstName,
            status: "rejected",
            content: rejectedProps.templateContent,
            baseContent: rejectedProps.baseContent,
          }),
          memberId: p.userId,
          emailType: "application_rejected",
          templateId: "application_status_rejected",
          templateVariables: { firstName },
        });
      })(),
    );
  }
  await settleChannels("application_rejected", tasks);
}

async function dispatchApplicationWaitlisted(p: ApplicationMemberStatusPayload): Promise<void> {
  const tasks: Promise<unknown>[] = [
    Promise.resolve().then(() =>
      track(p.actorUserId, EVENTS.APPLICATION_WAITLISTED, { applicationId: p.applicationId }),
    ),
    sendPush({
      userIds: [p.userId],
      title: "Application Update",
      body: "You've been added to the waitlist",
      category: "application_waitlisted",
      data: { type: "application", id: p.applicationId },
    }),
  ];
  if (p.profileEmail) {
    const firstName = deriveFirstName(p.profileName, "Applicant");
    tasks.push(
      (async () => {
        const waitlistedProps = await getEmailSendProps(
          "application_status_waitlisted",
          { firstName },
          { defaultSubject: "You're on the Waffles & House waitlist" },
        );
        await sendEmail({
          to: p.profileEmail as string,
          subject: waitlistedProps.subject,
          react: ApplicationStatusEmail({
            firstName,
            status: "waitlisted",
            content: waitlistedProps.templateContent,
            baseContent: waitlistedProps.baseContent,
          }),
          memberId: p.userId,
          emailType: "application_waitlisted",
          templateId: "application_status_waitlisted",
          templateVariables: { firstName },
        });
      })(),
    );
  }
  await settleChannels("application_waitlisted", tasks);
}

async function dispatchInterviewerAssigned(p: InterviewerAssignedPayload): Promise<void> {
  const tasks: Promise<unknown>[] = [
    (async () => {
      const interviewerProps = await getEmailSendProps(
        "interviewer_assigned",
        {
          interviewerFirstName: p.interviewerFirstName,
          applicantName: p.applicantName,
          applicationUrl: p.applicationUrl,
        },
        { defaultSubject: `Interview Assignment: ${p.applicantName}` },
      );
      await sendEmail({
        to: p.interviewerEmail,
        subject: interviewerProps.subject,
        react: InterviewerAssignedEmail({
          interviewerFirstName: p.interviewerFirstName,
          applicantName: p.applicantName,
          applicationUrl: p.applicationUrl,
          content: interviewerProps.templateContent,
          baseContent: interviewerProps.baseContent,
        }),
        memberId: p.interviewerUserId,
        emailType: "interviewer_assigned",
        templateId: "interviewer_assigned",
        templateVariables: {
          interviewerFirstName: p.interviewerFirstName,
          applicantName: p.applicantName,
          applicationUrl: p.applicationUrl,
        },
      });
    })(),
    sendPush({
      userIds: [p.interviewerUserId],
      title: "Interview Assignment",
      body: `You've been assigned to interview ${p.applicantName}`,
      category: "interviewer_assigned",
      data: { type: "application", id: p.applicationId },
    }),
  ];
  await settleChannels("interviewer_assigned", tasks);
}

async function dispatchShiftAssignedSingle(p: ShiftAssignedSinglePayload): Promise<void> {
  await settleChannels("shift_assigned_single", [
    (async () => {
      const { subject, baseContent, templateContent } = await getEmailSendProps(
        "shift_assignment_notification",
        { firstName: p.firstName, portalUrl: p.portalUrl },
        { defaultSubject: `You've been assigned to a shift – ${p.shiftType} on ${p.shiftDateFormatted}` },
      );
      await sendEmail({
        to: p.email,
        subject,
        react: ShiftAssignmentNotificationEmail({
          firstName: p.firstName,
          shifts: [
            { shiftType: p.shiftType, shiftDate: p.shiftDateFormatted, startTime: p.startTime, endTime: p.endTime },
          ],
          portalUrl: p.portalUrl,
          content: templateContent,
          baseContent,
        }),
        memberId: p.userId,
        emailType: "shift_assignment_notification",
        templateId: "shift_assignment_notification",
        templateVariables: {
          firstName: p.firstName,
          shiftType: p.shiftType,
          shiftDate: p.shiftDateFormatted,
          startTime: p.startTime,
          endTime: p.endTime,
          portalUrl: p.portalUrl,
        },
      });
    })(),
    sendPush({
      userIds: [p.userId],
      title: "Shift assignment",
      body: `${p.shiftType} on ${p.shiftDateFormatted} at ${p.startTime}`,
      category: "shift_assignment_notification",
      data: { shiftId: p.shiftId },
    }),
  ]);
}

async function dispatchShiftAssignmentsPublished(
  payload: ShiftAssignmentsPublishedPayload,
): Promise<AdminNotificationBulkResult> {
  const pushTasks = payload.pushUserIds.map((userId) =>
    sendPush({
      userIds: [userId],
      title: "Shift Assignments Published",
      body: "Your shift assignments are available",
      category: "shift_assignment_notification",
      data: { type: "shifts" },
    }),
  );
  const [emailSettled] = await Promise.allSettled([
    sendBulkEmails(payload.emails, "shift_assignment_notification"),
    settleChannels("shift_assignments_published_push", pushTasks),
  ]);
  if (emailSettled.status === "fulfilled") {
    return {
      succeeded: emailSettled.value.succeeded,
      failed: emailSettled.value.failed,
      total: emailSettled.value.total,
    };
  }
  logError(emailSettled.reason, { action: "dispatchShiftAssignmentsPublished", extra: { channel: "email" } });
  return { succeeded: 0, failed: payload.emails.length, total: payload.emails.length };
}

async function dispatchPaymentNudge(p: PaymentNudgePayload): Promise<void> {
  const firstName = deriveFirstName(p.name, "Camper");
  const dueDate = "ASAP";
  const amountOwedStr = formatCurrencyAmount(p.balance);
  const tasks: Promise<unknown>[] = [
    (async () => {
      const { subject, baseContent, templateContent } = await getEmailSendProps(
        "payment_reminder",
        { firstName, amountOwed: amountOwedStr, dueDate, paymentUrl: p.paymentUrl },
        { defaultSubject: `Payment Reminder: $${amountOwedStr} due`, memberId: p.memberId },
      );
      await sendEmail({
        to: p.email,
        subject,
        react: PaymentReminderEmail({
          firstName,
          amountOwed: p.balance,
          dueDate,
          paymentUrl: p.paymentUrl,
          content: templateContent,
          baseContent,
        }),
        memberId: p.memberId,
        emailType: "payment_nudge",
        templateId: "payment_reminder",
        templateVariables: { firstName, amountOwed: amountOwedStr, dueDate, paymentUrl: p.paymentUrl },
      });
    })(),
  ];
  if (shouldSendPaymentNudgePush(p.pushUserId)) {
    tasks.push(
      sendPush({
        userIds: [p.pushUserId],
        title: "Payment Reminder",
        body: `You have $${amountOwedStr} due`,
        category: "payment_nudge",
        data: { type: "payment", amount: amountOwedStr, paymentUrl: p.paymentUrl },
      }),
    );
  }
  await settleChannels("payment_nudge", tasks);
}

async function dispatchPaymentNudgeBulk(payload: {
  members: PaymentNudgeMemberRow[];
  paymentUrl: string;
}): Promise<AdminNotificationBulkResult> {
  const membersToNudge = payload.members.filter((m) => m.email && m.name && m.user_id);
  const [baseContent, rawTemplate] = await Promise.all([
    fetchEmailBaseContent("published"),
    fetchEmailTemplateContent("payment_reminder", "published"),
  ]);

  const emails: Array<{
    to: string;
    subject: string;
    react: ReturnType<typeof PaymentReminderEmail>;
    memberId: string;
  }> = [];

  for (const m of membersToNudge) {
    const balance = (m.amount_owed || 0) - (m.amount_paid || 0);
    const firstName = deriveFirstName(m.name, "Camper");
    const amountOwedStr = formatCurrencyAmount(balance);
    const dueDate = "ASAP";
    const vars = { firstName, amountOwed: amountOwedStr, dueDate, paymentUrl: payload.paymentUrl };
    const subject =
      rawTemplate?.subject != null && rawTemplate.subject.trim() !== ""
        ? interpolateVariables(rawTemplate.subject, vars)
        : `Payment Reminder: $${amountOwedStr} due`;
    const templateContent = rawTemplate ? interpolateTemplateContent(rawTemplate, vars) : null;
    const enrichedBase = (await withUnsubscribeUrl(baseContent, m.user_id as string)) ?? baseContent;
    emails.push({
      to: m.email as string,
      subject,
      react: PaymentReminderEmail({
        firstName,
        amountOwed: balance,
        dueDate,
        paymentUrl: payload.paymentUrl,
        content: templateContent,
        baseContent: enrichedBase,
      }),
      memberId: m.user_id as string,
    });
  }

  const pushTasks = payload.members
    .filter((m) => m.user_id)
    .map((m) => {
      const balance = (m.amount_owed || 0) - (m.amount_paid || 0);
      return sendPush({
        userIds: [m.user_id as string],
        title: "Payment Reminder",
        body: `You have $${formatCurrencyAmount(balance)} due`,
        category: "payment_nudge",
        data: { type: "payment", amount: formatCurrencyAmount(balance), paymentUrl: payload.paymentUrl },
      });
    });
  const [emailSettled] = await Promise.allSettled([
    sendBulkEmails(emails, "payment_nudge"),
    settleChannels("payment_nudge_bulk_push", pushTasks),
  ]);
  if (emailSettled.status === "fulfilled") {
    return {
      succeeded: emailSettled.value.succeeded,
      failed: emailSettled.value.failed,
      total: emailSettled.value.total,
    };
  }
  logError(emailSettled.reason, { action: "dispatchPaymentNudgeBulk", extra: { channel: "email" } });
  return { succeeded: 0, failed: emails.length, total: emails.length };
}

async function dispatchChatGroupInvites(p: ChatGroupInvitePayload): Promise<void> {
  const tasks: Promise<unknown>[] = [];
  const platformLabel = getPlatformLabel(p.chatGroup.platform);

  if (p.sendEmail) {
    for (const member of p.members) {
      if (!member.email) continue;
      const toEmail = member.email;
      const firstName = deriveFirstName(member.name, "Camper");
      tasks.push(
        (async () => {
          const { subject, baseContent, templateContent } = await getEmailSendProps(
            "chat_group_invitation",
            {
              firstName,
              groupName: p.chatGroup.name,
              platform: p.chatGroup.platform,
              platformLabel,
              description: p.chatGroup.description ?? "",
              inviteLink: p.chatGroup.invite_link,
              invitedByName: p.inviterName,
            },
            { defaultSubject: `Join ${p.chatGroup.name} on ${platformLabel}`, memberId: member.id },
          );
          await sendEmail({
            to: toEmail,
            subject,
            react: ChatGroupInvitationEmail({
              firstName,
              groupName: p.chatGroup.name,
              platform: p.chatGroup.platform,
              description: p.chatGroup.description,
              inviteLink: p.chatGroup.invite_link,
              invitedByName: p.inviterName || undefined,
              content: templateContent,
              baseContent,
            }),
            memberId: member.id,
            emailType: "chat_group_invitation",
            templateId: "chat_group_invitation",
            templateVariables: {
              firstName,
              groupName: p.chatGroup.name,
              platform: p.chatGroup.platform,
              platformLabel,
              description: p.chatGroup.description ?? "",
              inviteLink: p.chatGroup.invite_link,
              invitedByName: p.inviterName,
            },
          });
        })(),
      );
    }
  }

  if (p.sendPush && p.members.length > 0) {
    const userIdsForPush = p.members.map((m) => m.id);
    tasks.push(
      sendPush({
        userIds: userIdsForPush,
        title: `Join ${p.chatGroup.name}`,
        body: `You've been invited to join the ${p.chatGroup.name} chat group!`,
        category: "chat_group_invitation",
        data: { type: "chat_invitation", chat_group_id: p.chatGroup.id },
      }),
    );
  }

  await settleChannels("chat_group_invites", tasks);
}
