/**
 * Retry registry — maps template_id values (stored in email_logs) to re-render functions.
 * Each renderer reconstructs the React Email component from the stored template_variables.
 * Some renderers re-fetch CMS content (Storyblok) as part of re-rendering — retries are
 * not purely local/DB-driven. Add a new entry here whenever a new sendEmail() call stores
 * a templateId.
 */

import type React from "react";

import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

import { RETRYABLE_TEMPLATE_IDS } from "@/lib/email/retry-template-ids";
import { ApplicationMessage } from "@/lib/email/templates/application-message";
import { ApplicationReceivedEmail } from "@/lib/email/templates/application-received";
import { ApplicationStatusEmail } from "@/lib/email/templates/application-status";
import { BroadcastEmail } from "@/lib/email/templates/broadcast";
import { BulkImportWelcomeEmail } from "@/lib/email/templates/bulk-import-welcome";
import { ChatGroupInvitationEmail } from "@/lib/email/templates/chat-group-invitation";
import { DocumentReminderEmail } from "@/lib/email/templates/document-reminder";
import { DonationThanksEmail } from "@/lib/email/templates/donation-thanks";
import { InterviewCancellationEmail } from "@/lib/email/templates/interview-cancellation";
import { InterviewConfirmationEmail } from "@/lib/email/templates/interview-confirmation";
import { InterviewReplyForwardEmail } from "@/lib/email/templates/interview-reply-forward";
import { InterviewerAssignedEmail } from "@/lib/email/templates/interviewer-assigned";
import { KitchenBriefingEmail } from "@/lib/email/templates/kitchen-briefing";
import { NewApplicantNotificationEmail } from "@/lib/email/templates/new-applicant-notification";
import { PaymentConfirmationEmail } from "@/lib/email/templates/payment-confirmation";
import { PaymentReminderEmail } from "@/lib/email/templates/payment-reminder";
import { ShiftAssignmentNotificationEmail } from "@/lib/email/templates/shift-assignment-notification";
import { ShiftReminderEmail } from "@/lib/email/templates/shift-reminder";
import { SupportRequestEmail } from "@/lib/email/templates/support-request";
import { TravelDateNudgeEmail } from "@/lib/email/templates/travel-date-nudge";
import { getEmailSendProps } from "@/lib/storyblok/email-content";

export interface RetryRenderResult {
  subject: string;
  react: React.ReactElement;
}

type Renderer = (variables: Record<string, unknown>) => Promise<RetryRenderResult>;

type InviteVariant = "standard" | "manual" | "legacy";

function finiteNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function validDate(value: unknown): Date {
  if (!value)
    throw new Error("Missing required date field in template_variables — cannot retry without a valid timestamp");
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date value "${value}" in template_variables — cannot retry without a valid timestamp`);
  }
  return date;
}

function formatInterviewDateTime(date: Date, timezone: string): { interviewDate: string; interviewTime: string } {
  const localTime = toZonedTime(date, timezone);
  return {
    interviewDate: format(localTime, "EEEE, MMMM d, yyyy"),
    interviewTime: format(localTime, "h:mm a"),
  };
}

function formatCancelledInterviewDate(date: Date, timezone: string): string {
  return format(toZonedTime(date, timezone), "EEEE, MMMM d 'at' h:mm a");
}

const renderInterviewInvite = async (
  vars: Record<string, unknown>,
  variant: InviteVariant,
): Promise<RetryRenderResult> => {
  const firstName = String(vars.firstName ?? "Applicant");
  const rawInterviewLink = vars.interviewLink ? String(vars.interviewLink) : undefined;
  const legacyReplyToSchedule =
    vars.replyToSchedule === true ||
    (typeof vars.replyToSchedule === "string" && vars.replyToSchedule.toLowerCase() === "true");
  const replyToSchedule = variant === "manual" || (variant === "legacy" && legacyReplyToSchedule);
  const interviewLink = replyToSchedule ? undefined : rawInterviewLink;
  const templateId = replyToSchedule ? "application_status_invite_manual" : "application_status_invite";
  const templateVars = replyToSchedule ? { firstName } : { firstName, ...(interviewLink ? { interviewLink } : {}) };

  const props = await getEmailSendProps(templateId, templateVars, {
    defaultSubject: "Let's Chat! Interview Invite for Waffles & House",
  });

  return {
    subject: props.subject,
    react: ApplicationStatusEmail({
      firstName,
      status: "invite_sent",
      interviewLink,
      replyToSchedule,
      content: props.templateContent,
      baseContent: props.baseContent,
    }),
  };
};

const renderDocumentReminder = async (
  vars: Record<string, unknown>,
  templateId?: "document_reminder_initial" | "document_reminder_overdue",
): Promise<RetryRenderResult> => {
  const firstName = String(vars.firstName ?? "");
  const documentName = String(vars.documentName ?? "");
  const deadline = String(vars.deadline ?? "");
  const signUrl = String(vars.signUrl ?? "");
  const reminderType =
    templateId === "document_reminder_overdue"
      ? "overdue"
      : ((vars.reminderType ?? "initial") as "initial" | "7day" | "3day" | "1day" | "overdue");
  const storyblokId =
    templateId ?? (reminderType === "overdue" ? "document_reminder_overdue" : "document_reminder_initial");
  const props = await getEmailSendProps(
    storyblokId,
    { firstName, documentName, deadline, signUrl },
    { defaultSubject: `Action Required: Sign ${documentName || "document"}` },
  );
  return {
    subject: props.subject,
    react: DocumentReminderEmail({
      firstName,
      documentName,
      deadline,
      signUrl,
      reminderType,
      content: props.templateContent,
      baseContent: props.baseContent,
    }),
  };
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const RENDERERS: Record<string, Renderer> = {
  application_status_invite: async (vars) => renderInterviewInvite(vars, "standard"),

  application_status_invite_manual: async (vars) => renderInterviewInvite(vars, "manual"),

  // Backward compatibility: old email_logs rows stored this template_id.
  interview_invite: async (vars) => renderInterviewInvite(vars, "legacy"),

  application_status_approved: async (vars) => {
    const firstName = String(vars.firstName ?? "Camper");
    const paymentLink = String(vars.paymentLink ?? "");
    const props = await getEmailSendProps(
      "application_status_approved",
      { firstName, paymentLink },
      { defaultSubject: "Welcome to Waffles & House" },
    );
    return {
      subject: props.subject,
      react: ApplicationStatusEmail({
        firstName,
        status: "approved",
        paymentLink,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  application_status_rejected: async (vars) => {
    const firstName = String(vars.firstName ?? "Applicant");
    const props = await getEmailSendProps(
      "application_status_rejected",
      { firstName },
      { defaultSubject: "Update regarding your Waffles & House application" },
    );
    return {
      subject: props.subject,
      react: ApplicationStatusEmail({
        firstName,
        status: "rejected",
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  application_status_waitlisted: async (vars) => {
    const firstName = String(vars.firstName ?? "Applicant");
    const props = await getEmailSendProps(
      "application_status_waitlisted",
      { firstName },
      { defaultSubject: "You're on the Waffles & House waitlist" },
    );
    return {
      subject: props.subject,
      react: ApplicationStatusEmail({
        firstName,
        status: "waitlisted",
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  interviewer_assigned: async (vars) => {
    const interviewerFirstName = String(vars.interviewerFirstName ?? "");
    const applicantName = String(vars.applicantName ?? "");
    const applicationUrl = String(vars.applicationUrl ?? "");
    const props = await getEmailSendProps(
      "interviewer_assigned",
      { interviewerFirstName, applicantName, applicationUrl },
      { defaultSubject: `Interview Assignment: ${applicantName}` },
    );
    return {
      subject: props.subject,
      react: InterviewerAssignedEmail({
        interviewerFirstName,
        applicantName,
        applicationUrl,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  shift_assignment_notification: async (vars) => {
    const firstName = String(vars.firstName ?? "");
    const shiftType = String(vars.shiftType ?? "");
    const shiftDate = String(vars.shiftDate ?? "");
    const startTime = String(vars.startTime ?? "");
    const endTime = String(vars.endTime ?? "");
    const portalUrl = String(vars.portalUrl ?? "");
    const props = await getEmailSendProps(
      "shift_assignment_notification",
      { firstName, portalUrl },
      { defaultSubject: `You've been assigned to a shift – ${shiftType} on ${shiftDate}` },
    );
    return {
      subject: props.subject,
      react: ShiftAssignmentNotificationEmail({
        firstName,
        shifts: [{ shiftType, shiftDate, startTime, endTime }],
        portalUrl,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  payment_reminder: async (vars) => {
    const firstName = String(vars.firstName ?? "");
    const parsedAmount = Number.parseFloat(String(vars.amountOwed ?? "0"));
    const amountOwed = Number.isFinite(parsedAmount) ? parsedAmount : 0;
    const amountOwedStr = amountOwed.toFixed(2);
    const dueDate = String(vars.dueDate ?? "ASAP");
    const paymentUrl = String(vars.paymentUrl ?? "");
    const props = await getEmailSendProps(
      "payment_reminder",
      { firstName, amountOwed: amountOwedStr, dueDate, paymentUrl },
      { defaultSubject: `Payment Reminder: $${amountOwedStr} due` },
    );
    return {
      subject: props.subject,
      react: PaymentReminderEmail({
        firstName,
        amountOwed,
        dueDate,
        paymentUrl,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  application_received: async (vars) => {
    const firstName = String(vars.firstName ?? "Applicant");
    const props = await getEmailSendProps(
      "application_received",
      { firstName },
      { defaultSubject: "We received your application — Waffles & House" },
    );
    return {
      subject: props.subject,
      react: ApplicationReceivedEmail({
        firstName,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  new_applicant_notification: async (vars) => {
    const applicantName = String(vars.applicantName ?? "");
    const applicantEmail = String(vars.applicantEmail ?? "");
    const applicationsUrl = String(vars.applicationsUrl ?? "");
    const props = await getEmailSendProps(
      "new_applicant_notification",
      { applicantName, applicantEmail, applicationsUrl },
      { defaultSubject: applicantName ? `New application from ${applicantName}` : "New application" },
    );
    return {
      subject: props.subject,
      react: NewApplicantNotificationEmail({
        applicantName,
        applicantEmail,
        applicationsUrl,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  document_reminder: async (vars) => renderDocumentReminder(vars),

  document_reminder_initial: async (vars) => renderDocumentReminder(vars, "document_reminder_initial"),

  document_reminder_overdue: async (vars) => renderDocumentReminder(vars, "document_reminder_overdue"),

  donation_thanks: async (vars) => {
    const firstName = String(vars.firstName ?? "");
    const amount = finiteNumber(vars.amount);
    const formattedAmount = amount.toLocaleString("en-US", { style: "currency", currency: "USD" });
    const props = await getEmailSendProps(
      "donation_thanks",
      { firstName, amount: formattedAmount },
      { defaultSubject: "Thank you for your donation! - Waffles & House" },
    );
    return {
      subject: props.subject,
      react: DonationThanksEmail({
        firstName,
        amount,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  interview_confirmation: async (vars) => {
    const candidateName = String(vars.candidateName ?? "");
    const interviewerName = String(vars.interviewerName ?? "");
    const startsAt = validDate(vars.startsAt);
    const timezone = String(vars.timezone ?? "America/Los_Angeles");
    const meetLink = vars.meetLink ? String(vars.meetLink) : undefined;
    const duration = finiteNumber(vars.duration, 30);
    const isInterviewerCopy = vars.isInterviewerCopy === true || vars.isInterviewerCopy === "true";
    const storyblokId = isInterviewerCopy ? "interview_confirmation_interviewer" : "interview_confirmation_candidate";
    const { interviewDate, interviewTime } = formatInterviewDateTime(startsAt, timezone);
    const props = await getEmailSendProps(
      storyblokId,
      {
        candidateName,
        interviewerName,
        interviewDate,
        interviewTime,
        timezone,
        meetLink: meetLink ?? "",
        duration: String(duration),
      },
      { defaultSubject: "Interview Confirmed - Waffles & House" },
    );
    return {
      subject: props.subject,
      react: InterviewConfirmationEmail({
        candidateName,
        interviewerName,
        startsAt,
        timezone,
        meetLink,
        duration,
        isInterviewerCopy,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  interview_cancellation: async (vars) => {
    const candidateName = String(vars.candidateName ?? "");
    const wasAt = validDate(vars.wasAt);
    const timezone = String(vars.timezone ?? "America/Los_Angeles");
    const rebookUrl = vars.rebookUrl ? String(vars.rebookUrl) : undefined;
    const isInterviewerCopy = vars.isInterviewerCopy === true || vars.isInterviewerCopy === "true";
    const storyblokId = isInterviewerCopy ? "interview_cancellation_interviewer" : "interview_cancellation_candidate";
    const wasAtDate = formatCancelledInterviewDate(wasAt, timezone);
    const props = await getEmailSendProps(
      storyblokId,
      { candidateName, wasAtDate, timezone, rebookUrl: rebookUrl ?? "" },
      { defaultSubject: "Interview Cancelled - Waffles & House" },
    );
    return {
      subject: props.subject,
      react: InterviewCancellationEmail({
        candidateName,
        wasAt,
        timezone,
        rebookUrl,
        isInterviewerCopy,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  // No Storyblok content — fromEmail/messageBody/subject are the full message
  interview_reply_forward: async (vars) => {
    const fromEmail = String(vars.fromEmail ?? "");
    const messageBody = String(vars.messageBody ?? "");
    const subject = String(vars.subject ?? "Interview Reply");
    return {
      subject,
      react: InterviewReplyForwardEmail({
        fromEmail,
        messageBody,
        subject,
        baseContent: null,
      }),
    };
  },

  kitchen_briefing: async (vars) => {
    const date = String(vars.date ?? "");
    const briefingContent = String(vars.briefingContent ?? "");
    const props = await getEmailSendProps(
      "kitchen_briefing",
      { date, briefingContent },
      { defaultSubject: date ? `Kitchen Prep Briefing - ${date}` : "Kitchen Prep Briefing" },
    );
    return {
      subject: props.subject,
      react: KitchenBriefingEmail({
        date,
        briefingContent,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  payment_confirmation: async (vars) => {
    const firstName = String(vars.firstName ?? "");
    const amount = finiteNumber(vars.amount);
    const isFullyPaid = vars.isFullyPaid === true || vars.isFullyPaid === "true";
    const portalUrl = String(vars.portalUrl ?? "");
    const formattedAmount = amount.toLocaleString("en-US", { style: "currency", currency: "USD" });
    const storyblokId = isFullyPaid ? "payment_confirmation_full" : "payment_confirmation_partial";
    const props = await getEmailSendProps(
      storyblokId,
      { firstName, amount: formattedAmount, portalUrl },
      { defaultSubject: isFullyPaid ? "You're on the roster — Waffles & House" : "Payment received - Waffles & House" },
    );
    return {
      subject: props.subject,
      react: PaymentConfirmationEmail({
        firstName,
        amount,
        isFullyPaid,
        portalUrl,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  broadcast: async (vars) => {
    const firstName = String(vars.firstName ?? "");
    const subject = String(vars.subject ?? "");
    const body = String(vars.body ?? "");
    const props = await getEmailSendProps(
      "broadcast",
      { firstName, subject, body },
      { defaultSubject: subject || "Message from Waffles & House" },
    );
    return {
      subject: props.subject,
      react: BroadcastEmail({
        firstName,
        subject,
        body,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  bulk_import_welcome: async (vars) => {
    const firstName = String(vars.firstName ?? "");
    const props = await getEmailSendProps(
      "bulk_import_welcome",
      { firstName },
      { defaultSubject: "Welcome to the New Waffles & House Portal" },
    );
    return {
      subject: props.subject,
      react: BulkImportWelcomeEmail({
        firstName,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  shift_reminder: async (vars) => {
    const firstName = String(vars.firstName ?? "");
    const shiftType = String(vars.shiftType ?? "");
    const shiftDate = String(vars.shiftDate ?? "");
    const startTime = String(vars.startTime ?? "");
    const endTime = String(vars.endTime ?? "");
    const location = vars.location ? String(vars.location) : undefined;
    const props = await getEmailSendProps(
      "shift_reminder",
      { firstName, shiftType, shiftDate, startTime, endTime, location: location ?? "" },
      { defaultSubject: `Shift Reminder: ${shiftType || "Upcoming shift"}${shiftDate ? ` on ${shiftDate}` : ""}` },
    );
    return {
      subject: props.subject,
      react: ShiftReminderEmail({
        firstName,
        shiftType,
        shiftDate,
        startTime,
        endTime,
        location,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  travel_date_nudge: async (vars) => {
    const firstName = String(vars.firstName ?? "");
    const profileUrl = String(vars.profileUrl ?? "");
    const missingArrival = vars.missingArrival === true || vars.missingArrival === "true";
    const missingDeparture = vars.missingDeparture === true || vars.missingDeparture === "true";
    const props = await getEmailSendProps(
      "travel_date_nudge",
      { firstName, profileUrl },
      { defaultSubject: "Please confirm your travel dates for Burning Man" },
    );
    return {
      subject: props.subject,
      react: TravelDateNudgeEmail({
        firstName,
        profileUrl,
        missingArrival,
        missingDeparture,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  // No CMS body — subject and body are admin-composed; baseContent provides header/footer
  application_message: async (vars) => {
    const applicantName = String(vars.applicantName ?? "");
    const subject = String(vars.subject ?? "");
    const body = String(vars.body ?? "");
    const props = await getEmailSendProps(
      "application_message",
      { applicantName, subject, body },
      { defaultSubject: subject || "Message from Waffles & House" },
    );
    return {
      subject: props.subject,
      react: ApplicationMessage({
        applicantName,
        subject,
        body,
        baseContent: props.baseContent,
      }),
    };
  },

  chat_group_invitation: async (vars) => {
    const firstName = String(vars.firstName ?? "Camper");
    const groupName = String(vars.groupName ?? "");
    const platform = String(vars.platform ?? "");
    const platformLabel = String(vars.platformLabel ?? platform);
    const description = vars.description ? String(vars.description) : undefined;
    const inviteLink = String(vars.inviteLink ?? "");
    const invitedByName = vars.invitedByName ? String(vars.invitedByName) : undefined;
    const props = await getEmailSendProps(
      "chat_group_invitation",
      {
        firstName,
        groupName,
        platform,
        platformLabel,
        description: description ?? "",
        inviteLink,
        invitedByName: invitedByName ?? "",
      },
      { defaultSubject: `Join ${groupName} on ${platformLabel}` },
    );
    return {
      subject: props.subject,
      react: ChatGroupInvitationEmail({
        firstName,
        groupName,
        platform,
        description,
        inviteLink,
        invitedByName,
        content: props.templateContent,
        baseContent: props.baseContent,
      }),
    };
  },

  support_request: async (vars) => {
    const name = String(vars.name ?? "");
    const email = String(vars.email ?? "");
    const topic = String(vars.topic ?? "Other");
    const message = String(vars.message ?? "");
    const device = vars.device ? String(vars.device) : undefined;
    const appVersion = vars.appVersion ? String(vars.appVersion) : undefined;
    const submittedAt = String(vars.submittedAt ?? "");

    return {
      subject: `Support request: ${topic}`,
      react: SupportRequestEmail({
        name,
        email,
        topic,
        message,
        device,
        appVersion,
        submittedAt,
      }),
    };
  },
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Returns true if the registry has a renderer for the given templateId.
 * Use this to conditionally show the Retry button in the admin UI.
 */
export function isRetryable(templateId: string | null | undefined): boolean {
  return !!templateId && Object.hasOwn(RENDERERS, templateId);
}

export function getRetryableTemplateIds(): string[] {
  return [...RETRYABLE_TEMPLATE_IDS];
}

/**
 * Re-renders an email from stored template variables.
 * Throws if the templateId is not in the registry.
 */
export async function rerenderEmail(
  templateId: string,
  variables: Record<string, unknown>,
): Promise<RetryRenderResult> {
  const renderer = RENDERERS[templateId];
  if (!renderer) {
    throw new Error(
      `No retry renderer registered for template "${templateId}". ` +
        `Supported templates: ${Object.keys(RENDERERS).join(", ")}`,
    );
  }
  return renderer(variables);
}
