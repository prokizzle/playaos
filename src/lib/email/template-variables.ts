/**
 * Template variable definitions and serialization helpers.
 *
 * Maps each email template to its Resend-compatible variables with types,
 * formatting rules, and serialization functions. Used by Card #187's
 * template override system to pass variables to Resend's template API.
 */

import type { EmailType } from "@/lib/contracts/emails";

// ---------------------------------------------------------------------------
// React-only templates (cannot use Resend template overrides)
// ---------------------------------------------------------------------------

/**
 * Email types that require React rendering due to complex/dynamic content:
 * - shift_assignment_notification: renders dynamic-length array of shift cards
 * - onboarding_reminder: renders dynamic-length array of pending action items
 * - member_logistics_notification: renders array of change details
 */
export const REACT_ONLY_TYPES: ReadonlySet<EmailType> = new Set([
  "shift_assignment_notification",
  "onboarding_reminder",
  "member_logistics_notification",
]);

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

/** Format cents or dollars to display string: 1495 → "$1,495.00" */
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(amount);
}

/** Format a Date to a readable date string: "Saturday, March 15, 2025" */
export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

/** Format a Date to a readable time string: "6:00 PM" */
export function formatTime(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

// ---------------------------------------------------------------------------
// Variable definitions per template type
// ---------------------------------------------------------------------------

interface VariableDefinition {
  key: string;
  type: "string" | "number" | "boolean";
  description: string;
  formatting?: "currency" | "date" | "time" | "nl2br";
}

/**
 * Complete variable mapping for all email template types.
 * Keys are EmailType values; values document what variables the Resend
 * template expects. Templates not listed here either have no variables
 * or are React-only (see REACT_ONLY_TYPES).
 *
 * For templates with multiple preview variants (e.g., payment_confirmation
 * → partial/full), the variable set covers all variants.
 */
export const TEMPLATE_VARIABLE_MAP: Partial<Record<EmailType, VariableDefinition[]>> = {
  application_received: [{ key: "firstName", type: "string", description: "Applicant's first name" }],

  application_message: [
    { key: "applicantName", type: "string", description: "Applicant's full name" },
    { key: "subject", type: "string", description: "Message subject line" },
    { key: "body", type: "string", description: "Message body (may contain newlines)", formatting: "nl2br" },
  ],

  application_approved: [
    { key: "firstName", type: "string", description: "Applicant's first name" },
    { key: "paymentLink", type: "string", description: "URL to payment page" },
    { key: "whatsappUrl", type: "string", description: "WhatsApp group invite URL" },
    { key: "instagramUrl", type: "string", description: "Instagram page URL" },
  ],

  application_rejected: [
    { key: "firstName", type: "string", description: "Applicant's first name" },
    { key: "rejectionReason", type: "string", description: "Optional rejection reason" },
  ],

  application_waitlisted: [{ key: "firstName", type: "string", description: "Applicant's first name" }],

  interview_invite: [
    { key: "firstName", type: "string", description: "Applicant's first name" },
    { key: "interviewLink", type: "string", description: "URL to schedule interview" },
    { key: "replyToSchedule", type: "boolean", description: "If true, ask to reply instead of using link" },
  ],

  interviewer_assigned: [
    { key: "interviewerFirstName", type: "string", description: "Interviewer's first name" },
    { key: "applicantName", type: "string", description: "Applicant's full name" },
    { key: "applicationUrl", type: "string", description: "URL to view application" },
  ],

  interview_confirmation: [
    { key: "candidateName", type: "string", description: "Candidate's name" },
    { key: "interviewerName", type: "string", description: "Interviewer's name" },
    { key: "interviewDate", type: "string", description: "Pre-formatted date string", formatting: "date" },
    { key: "interviewTime", type: "string", description: "Pre-formatted time string", formatting: "time" },
    { key: "timezone", type: "string", description: "Timezone display name" },
    { key: "meetLink", type: "string", description: "Google Meet / video call URL" },
    { key: "duration", type: "number", description: "Interview duration in minutes" },
    { key: "isInterviewerCopy", type: "boolean", description: "True for interviewer variant" },
  ],

  interview_cancellation: [
    { key: "candidateName", type: "string", description: "Candidate's name" },
    { key: "wasAtDate", type: "string", description: "Pre-formatted date of cancelled interview", formatting: "date" },
    { key: "wasAtTime", type: "string", description: "Pre-formatted time of cancelled interview", formatting: "time" },
    { key: "timezone", type: "string", description: "Timezone display name" },
    { key: "rebookUrl", type: "string", description: "URL to rebook interview" },
    { key: "isInterviewerCopy", type: "boolean", description: "True for interviewer variant" },
  ],

  interview_reply_forward: [
    { key: "fromEmail", type: "string", description: "Sender's email address" },
    { key: "subject", type: "string", description: "Original email subject" },
    { key: "messageBody", type: "string", description: "Message content (may contain newlines)", formatting: "nl2br" },
  ],

  chat_group_invitation: [
    { key: "firstName", type: "string", description: "Recipient's first name" },
    { key: "groupName", type: "string", description: "Chat group name" },
    { key: "platform", type: "string", description: "Platform name (e.g., whatsapp, signal)" },
    { key: "description", type: "string", description: "Optional group description" },
    { key: "inviteLink", type: "string", description: "Invite URL" },
    { key: "invitedByName", type: "string", description: "Name of person who invited" },
  ],

  payment_confirmation: [
    { key: "firstName", type: "string", description: "Member's first name" },
    { key: "amount", type: "string", description: "Payment amount (pre-formatted)", formatting: "currency" },
    { key: "isFullyPaid", type: "boolean", description: "True if dues are fully paid" },
    { key: "portalUrl", type: "string", description: "URL to member portal" },
  ],

  payment_reminder: [
    { key: "firstName", type: "string", description: "Member's first name" },
    { key: "amountOwed", type: "string", description: "Amount owed (pre-formatted)", formatting: "currency" },
    { key: "dueDate", type: "string", description: "Due date string" },
    { key: "paymentUrl", type: "string", description: "URL to payment page" },
  ],

  payment_nudge: [
    { key: "firstName", type: "string", description: "Member's first name" },
    { key: "amountOwed", type: "string", description: "Amount owed (pre-formatted)", formatting: "currency" },
    { key: "paymentUrl", type: "string", description: "URL to payment page" },
  ],

  donation_thanks: [
    { key: "firstName", type: "string", description: "Donor's first name" },
    { key: "amount", type: "string", description: "Donation amount (pre-formatted)", formatting: "currency" },
  ],

  shift_reminder: [
    { key: "firstName", type: "string", description: "Member's first name" },
    { key: "shiftType", type: "string", description: "Type of shift (e.g., Service Shift)" },
    { key: "shiftDate", type: "string", description: "Formatted date of shift" },
    { key: "startTime", type: "string", description: "Shift start time" },
    { key: "endTime", type: "string", description: "Shift end time" },
    { key: "location", type: "string", description: "Shift location" },
  ],

  document_reminder: [
    { key: "firstName", type: "string", description: "Member's first name" },
    { key: "documentName", type: "string", description: "Name of the document" },
    { key: "deadline", type: "string", description: "Formatted deadline date" },
    { key: "signUrl", type: "string", description: "URL to sign the document" },
    { key: "reminderType", type: "string", description: "Urgency level: initial, 7day, 3day, 1day, overdue" },
  ],

  kitchen_briefing: [
    { key: "date", type: "string", description: "Briefing date" },
    {
      key: "briefingContent",
      type: "string",
      description: "Full briefing text (may contain newlines)",
      formatting: "nl2br",
    },
  ],

  broadcast: [
    { key: "firstName", type: "string", description: "Recipient's first name" },
    { key: "subject", type: "string", description: "Broadcast subject" },
    { key: "body", type: "string", description: "Broadcast body (HTML or plain text)", formatting: "nl2br" },
  ],

  new_applicant_notification: [
    { key: "applicantName", type: "string", description: "Applicant's full name" },
    { key: "applicantEmail", type: "string", description: "Applicant's email address" },
    { key: "applicationsUrl", type: "string", description: "URL to applications admin page" },
  ],

  bulk_import_welcome: [{ key: "firstName", type: "string", description: "Member's first name" }],

  travel_date_nudge: [
    { key: "firstName", type: "string", description: "Member's first name" },
    { key: "profileUrl", type: "string", description: "URL to profile page" },
    { key: "missingArrival", type: "boolean", description: "True if arrival date is missing/unsure" },
    { key: "missingDeparture", type: "boolean", description: "True if departure date is missing/unsure" },
  ],
};

/**
 * Get the variable definitions for an email type.
 * Returns undefined for React-only types and types with no variables.
 */
export function getVariableDefinitions(emailType: EmailType): VariableDefinition[] | undefined {
  if (REACT_ONLY_TYPES.has(emailType)) return undefined;
  return TEMPLATE_VARIABLE_MAP[emailType];
}
