import type { EmailType } from "@/lib/contracts/emails";
import { getDefaultEmailFrom, getDefaultEmailFromName } from "@/lib/contracts/emails";
import { logError, logInfo } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

import { enqueueResend, getResend } from "./resend-client";
import { getTemplateOverride } from "./template-overrides";

function getFromEmail() {
  return process.env.EMAIL_FROM || getDefaultEmailFrom();
}
function getFromName() {
  return process.env.EMAIL_FROM_NAME || getDefaultEmailFromName();
}

export interface EmailAttachment {
  content: string | Buffer;
  filename: string;
  contentType?: string;
}

export interface SendEmailOptions {
  to: string;
  subject: string;
  react: React.ReactElement;
  memberId?: string;
  emailType: EmailType;
  broadcastId?: string;
  replyTo?: string;
  attachments?: EmailAttachment[];
  /** Variables for Resend template rendering. Only used when the email type
   *  has an enabled template override. Keys must match `{{variable}}` placeholders
   *  in the Resend-hosted template. */
  templateVariables?: Record<string, string | number>;
}

export async function sendEmail({
  to,
  subject,
  react,
  memberId,
  emailType,
  broadcastId,
  replyTo,
  attachments,
  templateVariables,
}: SendEmailOptions) {
  const supabase = await createClient();

  // Check for Resend template override
  const override = getTemplateOverride(emailType);
  const useTemplate = override?.enabled === true && !!override.resendTemplateId;

  // Log email attempt for debugging
  logInfo(`Attempting to send "${emailType}" to ${to}${useTemplate ? " (via Resend template)" : ""}`, {
    action: "sendEmail",
  });

  try {
    const resend = getResend();
    const { data, error } = await enqueueResend(() =>
      useTemplate
        ? resend.emails.send({
            from: `${getFromName()} <${getFromEmail()}>`,
            to,
            subject,
            template: {
              id: override.resendTemplateId,
              ...(templateVariables && { variables: templateVariables }),
            },
            ...(replyTo && { reply_to: replyTo }),
          })
        : resend.emails.send({
            from: `${getFromName()} <${getFromEmail()}>`,
            to,
            subject,
            react,
            ...(replyTo && { reply_to: replyTo }),
            ...(attachments && { attachments }),
          }),
    );

    if (error) {
      logError(error, { action: "sendEmail", extra: { emailType, to } });
      throw error;
    }

    logInfo(`Successfully sent "${emailType}" to ${to}, Resend ID: ${data?.id}`, { action: "sendEmail" });

    // Log the email
    await supabase.from("email_logs").insert({
      user_id: memberId, // memberId is now userId
      email_type: emailType,
      broadcast_id: broadcastId,
      subject,
      resend_id: data?.id,
    });

    return { success: true, id: data?.id };
  } catch (error) {
    logError(error, { action: "sendEmail", extra: { emailType, to, subject, memberId, fromEmail: getFromEmail() } });
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

export async function sendBulkEmails(
  emails: Array<{
    to: string;
    subject: string;
    react: React.ReactElement;
    memberId: string;
    attachments?: EmailAttachment[];
  }>,
  emailType: EmailType,
  broadcastId?: string,
) {
  let succeeded = 0;
  let failed = 0;

  for (const email of emails) {
    const result = await sendEmail({
      ...email,
      emailType,
      broadcastId,
    });
    if (result.success) {
      succeeded++;
    } else {
      failed++;
    }
  }

  return { succeeded, failed, total: emails.length };
}
