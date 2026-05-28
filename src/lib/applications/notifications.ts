/**
 * Applicant notification dispatcher (PLA-489).
 *
 * Root-`src/` mirror of apps/portal/src/app/admin/applications/notifications.ts,
 * using the root `@/lib/email` modules so the embed admin transition core
 * (transition.ts) can reuse the exact same applicant-status email side-effect
 * as the internal admin server actions.
 */

import { sendEmail } from "@/lib/email/client";
import { getEmailSendProps } from "@/lib/email/email-content";
import type { EmailPreviewId } from "@/lib/email/preview-metadata";
import { ApplicationStatusEmail } from "@/lib/email/templates/application-status";

export type ApplicantStatus = "invite_sent" | "approved" | "rejected" | "waitlisted";

export type ApplicantEmailType =
  | "interview_invite"
  | "application_approved"
  | "application_rejected"
  | "application_waitlisted";

/**
 * Render + send the applicant-status email. Resolves the template content via
 * `getEmailSendProps`, then dispatches via the `ApplicationStatusEmail`
 * React-Email component. `extras` carries the per-status props the component
 * accepts but most statuses don't use (e.g. `interviewLink`, `paymentLink`).
 */
export async function sendApplicantStatusEmail(args: {
  to: string;
  memberId: string;
  orgId: string;
  firstName: string;
  status: ApplicantStatus;
  templateId: EmailPreviewId;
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
  const extras = args.extras;
  await sendEmail({
    to: args.to,
    subject: props.subject,
    react: ApplicationStatusEmail({
      firstName: args.firstName,
      status: args.status,
      content: props.templateContent,
      baseContent: props.baseContent,
      ...(extras
        ? {
            interviewLink: extras.interviewLink ?? undefined,
            replyToSchedule: extras.replyToSchedule,
            paymentLink: extras.paymentLink,
          }
        : {}),
    }),
    memberId: args.memberId,
    emailType: args.emailType,
    replyTo: args.replyTo ?? undefined,
    orgId: args.orgId,
  });
}
