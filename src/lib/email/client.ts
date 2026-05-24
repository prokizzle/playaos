import type { EmailType } from "@playa-os/portal-data/contracts/emails";
import { getDefaultEmailFrom, getDefaultEmailFromName } from "@playa-os/portal-data/contracts/emails";
import { logError, logInfo } from "@playa-os/portal-infra/errors/logger";
import { isQueueEnabled } from "@playa-os/portal-infra/queue/config";
import { enqueue } from "@playa-os/portal-infra/queue/producer";
import type { EmailQueuePayload } from "@playa-os/portal-infra/queue/types";
import { render } from "@react-email/components";

import { getDefaultOrgId } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { emailLogs } from "@/lib/drizzle/schema/schema";

import { getEmailProvider } from "./providers/resolve";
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
  /** Org ID for provider resolution and email logging. Falls back to getDefaultOrgId() when omitted. */
  orgId?: string;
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
  orgId,
  templateVariables,
}: SendEmailOptions) {
  // Queue path: pre-render HTML and enqueue
  // NOTE: Queue path uses global Resend API key via the consumer.
  // Org-specific providers and template overrides are bypassed.
  // Emails with attachments fall through to direct send (below).
  // Bypass queue when attachments are present — consumer doesn't support them
  if (isQueueEnabled("email") && !attachments?.length) {
    try {
      const html = await render(react);
      const payload: EmailQueuePayload = {
        type: "email",
        to,
        subject,
        emailType,
        html,
        from: `${getFromName()} <${getFromEmail()}>`,
        memberId,
        orgId: orgId ?? (await getDefaultOrgId()),
        replyTo,
        broadcastId,
        retryCount: 0,
      };
      const { msgId } = await enqueue("email", payload);
      logInfo(`Queued "${emailType}" to ${to}, msgId: ${msgId}`, { action: "sendEmail" });
      return { success: true, id: `queued:${msgId}` };
    } catch (error) {
      logError(error, { action: "sendEmail.enqueue", extra: { emailType, to } });
      return { success: false, error: error instanceof Error ? error.message : "Queue error" };
    }
  }

  // Log email attempt for debugging
  logInfo(`Attempting to send "${emailType}" to ${to}`, {
    action: "sendEmail",
  });

  try {
    const provider = await getEmailProvider(orgId ?? null);

    // Check for Resend template override (only applicable when provider is Resend)
    const override = getTemplateOverride(emailType);
    const useTemplate = provider.name === "resend" && override?.enabled === true && !!override.resendTemplateId;

    let result: { id?: string };

    if (useTemplate) {
      // Template path: use the resolved ResendProvider's sendTemplate method
      // This ensures org-configured Resend keys are used correctly
      const { ResendProvider } = await import("./providers/resend");
      if (!(provider instanceof ResendProvider)) throw new Error("Template overrides require ResendProvider");
      result = await provider.sendTemplate({
        from: `${getFromName()} <${getFromEmail()}>`,
        to,
        subject,
        templateId: override.resendTemplateId,
        variables: templateVariables,
        replyTo,
      });
    } else {
      result = await provider.sendEmail({
        from: `${getFromName()} <${getFromEmail()}>`,
        to,
        subject,
        react,
        replyTo,
        attachments,
      });
    }

    logInfo(`Successfully sent "${emailType}" to ${to}, ID: ${result?.id}`, { action: "sendEmail" });

    // Log the email
    const resolvedOrgId = orgId ?? (await getDefaultOrgId());
    await db.insert(emailLogs).values({
      orgId: resolvedOrgId,
      userId: memberId,
      emailType,
      broadcastId,
      subject,
    });

    return { success: true, id: result?.id };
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
  orgId?: string,
) {
  let succeeded = 0;
  let failed = 0;

  for (const email of emails) {
    const result = await sendEmail({
      ...email,
      emailType,
      broadcastId,
      orgId,
    });
    if (result.success) {
      succeeded++;
    } else {
      failed++;
    }
  }

  return { succeeded, failed, total: emails.length };
}
