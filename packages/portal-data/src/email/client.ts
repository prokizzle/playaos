import { PlanLimitError } from "@playa-os/db/plan-limit-error";
import type { EmailType } from "@playa-os/portal-data/contracts/emails";
import { getDefaultEmailFrom, getDefaultEmailFromName } from "@playa-os/portal-data/contracts/emails";
import { logError, logInfo, logWarning } from "@playa-os/portal-infra/errors/logger";
import type { EmailQueuePayload } from "@playa-os/queue";
import { enqueue, isQueueEnabled } from "@playa-os/queue";
import { render } from "react-email";

import { isDemoMode } from "../demo-mode";
import { insertEmailLogWithRetry } from "./insert-email-log";
import { getEmailProvider } from "./providers/resolve";
import { EmailRejectedError } from "./providers/types";
import { enqueueEmailRetry } from "./retry-enqueue";
import { isSuppressed } from "./suppression";
import { getTemplateOverride } from "./template-overrides";

function getFromEmail() {
  return process.env.EMAIL_FROM || getDefaultEmailFrom();
}
function getFromName() {
  return process.env.EMAIL_FROM_NAME || getDefaultEmailFromName();
}

/**
 * PLA-1097: enqueue() (@playa-os/queue) throws two distinct shapes — a payload validation
 * error (a real code bug that will keep failing on every retry, should page) and an RPC
 * failure reaching pgmq via Supabase (self-heals once email_retries picks it back up). Only
 * the RPC-failure shape is eligible for the logWarning downgrade below.
 */
function isTransientQueueError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith("Failed to enqueue to ");
}

/** Best-effort SMTP code: nodemailer surfaces `responseCode`; absent for most Resend errors. */
function smtpCodeOf(error: unknown): number | null {
  const code = error && typeof error === "object" ? (error as { responseCode?: unknown }).responseCode : undefined;
  return typeof code === "number" ? code : null;
}

/**
 * PLA-801: `email_retries` is the single retry system (D3). Every non-immediate failure that can
 * be re-sent from stored HTML records a row here; the retry executor is the only thing that
 * re-sends it. Returns whether the row was recorded — the enqueue error is logged, never thrown,
 * so it cannot mask the send error.
 */
async function recordRetry(input: {
  orgId: string;
  to: string;
  subject: string;
  emailType: EmailType;
  react: React.ReactElement;
  error: unknown;
  replyTo?: string;
}): Promise<boolean> {
  try {
    await enqueueEmailRetry({
      orgId: input.orgId,
      to: input.to,
      subject: input.subject,
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      emailType: input.emailType,
      react: input.react,
      smtpCode: smtpCodeOf(input.error),
      smtpMessage: input.error instanceof Error ? input.error.message : null,
    });
    return true;
  } catch (e) {
    logError(e, { action: "sendEmail.enqueueRetry", extra: { emailType: input.emailType, to: input.to } });
    return false;
  }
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
  /** Org ID for provider resolution and email logging. */
  orgId: string;
  /** Variables for Resend template rendering. Only used when the email type
   *  has an enabled template override. Keys must match `{{variable}}` placeholders
   *  in the Resend-hosted template. */
  templateVariables?: Record<string, string | number>;
  /** Send-first workflows own recovery: never queue or schedule a delayed retry. */
  immediate?: boolean;
  idempotencyKey?: string;
}

export interface SendEmailOutcome {
  success: boolean;
  id?: string;
  error?: string;
  /** Set on failure only when the message provably was not sent (safe to release a send-once claim). */
  notSent?: boolean;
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
  immediate,
  idempotencyKey,
}: SendEmailOptions): Promise<SendEmailOutcome> {
  if (isDemoMode()) {
    logInfo(`Skipped external email for demo deployment: "${emailType}"`, { action: "sendEmail.demoSuppressed" });
    return { success: false, error: "External email is disabled in demo mode", notSent: true };
  }

  if (await isSuppressed(to, orgId)) {
    logInfo(`Skipped suppressed recipient for "${emailType}"`, {
      action: "sendEmail.suppressed",
      extra: { emailType, to },
    });
    return { success: false, error: "Recipient address is suppressed", notSent: true };
  }

  // Resolve before enqueue so a camp's SES configuration cannot use global queue credentials.
  let dispatched = false;
  try {
    const provider = await getEmailProvider(orgId);
    // Queue path: pre-render HTML and enqueue
    // NOTE: Queue path uses global Resend API key via the consumer.
    // Explicit camp SES configuration uses the direct/retry path instead.
    // Emails with attachments fall through to direct send (below).
    // Bypass queue when attachments are present — consumer doesn't support them
    if (!provider.requiresDirectSend && !immediate && isQueueEnabled("email") && !attachments?.length) {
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
          orgId,
          replyTo,
          broadcastId,
          retryCount: 0,
        };
        const { msgId } = await enqueue("email", payload);
        logInfo(`Queued "${emailType}" to ${to}, msgId: ${msgId}`, { action: "sendEmail" });
        return { success: true, id: `queued:${msgId}` };
      } catch (error) {
        // PLA-801: the email didn't get queued — record a retry with the content.
        const retryRecorded = await recordRetry({ orgId, to, subject, emailType, react, error, replyTo });

        // PLA-1097: a transient queue RPC failure with a retry row recorded will self-heal
        // via the retry cron — page only when that safety net didn't actually catch it.
        if (retryRecorded && isTransientQueueError(error)) {
          logWarning("sendEmail enqueue failed transiently, retry recorded", {
            action: "sendEmail.enqueue",
            extra: { emailType, to, error: error instanceof Error ? error.message : String(error) },
          });
        } else {
          logError(error, { action: "sendEmail.enqueue", extra: { emailType, to } });
        }

        return { success: false, error: error instanceof Error ? error.message : "Queue error" };
      }
    }

    // Log email attempt for debugging
    logInfo(`Attempting to send "${emailType}" to ${to}`, {
      action: "sendEmail",
    });

    // Check for Resend template override (only applicable when provider is Resend)
    const override = getTemplateOverride(emailType);
    const useTemplate = provider.name === "resend" && override?.enabled === true && !!override.resendTemplateId;

    let result: { id?: string };

    if (useTemplate) {
      // Template path: use the resolved ResendProvider's sendTemplate method
      // This ensures org-configured Resend keys are used correctly
      const { ResendProvider } = await import("./providers/resend");
      if (!(provider instanceof ResendProvider)) throw new Error("Template overrides require ResendProvider");
      dispatched = true;
      result = await provider.sendTemplate({
        from: `${getFromName()} <${getFromEmail()}>`,
        to,
        subject,
        templateId: override.resendTemplateId,
        variables: templateVariables,
        idempotencyKey,
        replyTo,
      });
    } else {
      dispatched = true;
      result = await provider.sendEmail({
        from: `${getFromName()} <${getFromEmail()}>`,
        to,
        subject,
        react,
        replyTo,
        attachments,
        idempotencyKey,
      });
    }

    logInfo(`Successfully sent "${emailType}" to ${to}, ID: ${result?.id}`, { action: "sendEmail" });

    // SES events correlate through ses_message_id, including direct camp sends.
    // Other providers retain their own provider_message_id.
    try {
      await insertEmailLogWithRetry({
        orgId,
        userId: memberId,
        emailType,
        broadcastId,
        subject,
        providerMessageId: provider.name === "ses" ? null : (result?.id ?? null),
        ...(provider.name === "ses" ? { sesMessageId: result?.id ?? null } : {}),
      });
    } catch (error) {
      // Email already sent — do not fail the send or enqueue a retry.
      logError(error, { action: "insertEmailLogWithRetry", extra: { emailType, orgId } });
    }

    return { success: true, id: result?.id };
  } catch (error) {
    logError(error, { action: "sendEmail", extra: { emailType, to, subject, memberId, fromEmail: getFromEmail() } });
    // PLA-801: record the failure for retry. Skip attachment sends (stored HTML can't
    // carry attachments) and plan-limit failures (a free-plan org can't send at all, so
    // retrying is futile). The enqueue error is caught+logged so it can't mask the send error.
    if (!immediate && !attachments?.length && !(error instanceof PlanLimitError)) {
      await recordRetry({ orgId, to, subject, emailType, react, error, replyTo });
    }
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
      // Definite non-delivery: nothing reached the provider, the provider refused the request,
      // or the SMTP server answered with a rejection code. Anything else (timeouts, 5xx) may
      // have been accepted, so send-once callers must treat it as uncertain.
      ...(!dispatched || error instanceof EmailRejectedError || smtpCodeOf(error) !== null ? { notSent: true } : {}),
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
  orgId: string,
  broadcastId?: string,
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
