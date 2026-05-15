/**
 * Applicant notification dispatcher (PLA-224 — parity from waffles-admin-app).
 *
 * Server actions that transition an application status
 * (`sendInterviewInvite`, `approveApplication`, `rejectApplication`,
 * `waitlistApplication`) used to inline ~16 lines of identical email
 * setup at each call site:
 *
 *   const props = await getEmailSendProps(<templateId>, vars, { defaultSubject });
 *   await sendEmail({
 *     to: email,
 *     subject: props.subject,
 *     react: ApplicationStatusEmail({ firstName, status, content: props.templateContent, ... }),
 *     memberId, emailType, replyTo, orgId,
 *   });
 *
 * Consolidated here so future changes (template renderer swap, retry
 * policy, observability, audit) live in one place.
 */

import { sendEmail } from "@/lib/email/client";
import { getEmailSendProps } from "@/lib/email/email-content";
import { ApplicationStatusEmail } from "@/lib/email/templates/application-status";

export type ApplicantStatus = "invite_sent" | "approved" | "rejected" | "waitlisted";

export type ApplicantEmailType =
  | "interview_invite"
  | "application_approved"
  | "application_rejected"
  | "application_waitlisted";

/**
 * Render + send the applicant-status email. Resolves the template
 * content via `getEmailSendProps`, then dispatches via the
 * `ApplicationStatusEmail` React-Email component.
 *
 * `extras` carries the per-status props that the email component
 * accepts but most statuses don't use (e.g. `interviewLink` for
 * `invite_sent`, `paymentLink` for `approved`).
 */
export async function sendApplicantStatusEmail(args: {
  to: string;
  memberId: string;
  orgId: string;
  firstName: string;
  status: ApplicantStatus;
  templateId: string;
  templateVars: Record<string, string>;
  defaultSubject: string;
  emailType: ApplicantEmailType;
  replyTo?: string | null;
  extras?: {
    interviewLink?: string | null;
    replyToSchedule?: boolean;
    paymentLink?: string;
  };
}): Promise<void> {
  const props = await getEmailSendProps(args.templateId, args.templateVars, {
    defaultSubject: args.defaultSubject,
  });
  await sendEmail({
    to: args.to,
    subject: props.subject,
    react: ApplicationStatusEmail({
      firstName: args.firstName,
      status: args.status,
      content: props.templateContent,
      baseContent: props.baseContent,
      ...args.extras,
    }),
    memberId: args.memberId,
    emailType: args.emailType,
    replyTo: args.replyTo ?? null,
    orgId: args.orgId,
  });
}
