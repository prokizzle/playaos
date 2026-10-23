import { render } from "@react-email/render";

import type { EmailType } from "@/lib/contracts/emails";
import { getDefaultFrom } from "@/lib/contracts/emails";
import { RETRYABLE_TEMPLATE_IDS } from "@/lib/email/retry-template-ids";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { isTransientSupabaseError, retryOnTransientError } from "@/lib/supabase/transient";

import { randomUUID } from "node:crypto";

const IS_LOCAL_DEV = process.env.NODE_ENV === "development";

const RETRYABLE_TEMPLATE_ID_SET: ReadonlySet<string> = new Set(RETRYABLE_TEMPLATE_IDS);

/**
 * True when an enqueue failure will be picked up again by the email-retry cron.
 *
 * The cron re-sends `email_logs` rows left in `failed`, so a transport blip on
 * the pgmq/SQS hand-off is a delayed send, not a lost email — provided we
 * actually wrote the log row and its template has a retry renderer registered.
 * Those are the WAFFLES-ADMIN-7D occurrences: two `TypeError: fetch failed`
 * within the same second, on templates the cron already covers.
 *
 * Anything else (no log row, unregistered template, non-transport error) is a
 * real dropped email and must keep paging.
 */
function isSelfHealingEnqueueFailure(error: unknown, emailLogId: string | undefined, templateId: string): boolean {
  if (!emailLogId) return false;
  if (!RETRYABLE_TEMPLATE_ID_SET.has(templateId)) return false;
  return isTransientSupabaseError(error instanceof Error ? { message: error.message } : null);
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
  /** Template ID for retry capability (e.g., "interview_invite", "payment_confirmation") */
  templateId?: string;
  /** Template variables for retry — stored in email_logs so emails can be re-rendered */
  templateVariables?: Record<string, unknown>;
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
  templateId,
  templateVariables,
}: SendEmailOptions): Promise<{ success: boolean; error?: string }> {
  // Under PlayaOS, PlayaOS owns outbound email. Both the email_logs row and the
  // pgmq hand-off live in the legacy database, so neither may run here.
  if (globalBackend() === "playaos") {
    const message = "sendEmail is disabled under PLAYAOS_BACKEND=playaos; PlayaOS owns outbound email";
    logWarning(message, {
      action: "sendEmail.skipped.playaosBackend",
      extra: { emailType, templateId: templateId ?? emailType },
    });
    return { success: false, error: message };
  }

  // In local dev, route all emails to Mailpit instead of the production provider (SES or Resend)
  if (IS_LOCAL_DEV) {
    logInfo(`[DEV] Sending "${emailType}" to Mailpit (${to})`, { action: "sendEmail" });
    const { sendViaSmtp } = await import("./local-smtp");
    const result = await sendViaSmtp({ to, subject, react, replyTo, attachments });
    if (result.success) {
      const supabase = await createClient();
      await supabase.from("email_logs").insert({
        user_id: memberId,
        email_type: emailType,
        broadcast_id: broadcastId,
        subject,
        recipient_email: to,
        template_id: templateId ?? emailType,
        template_variables: (templateVariables ?? {}) as Record<string, string>,
        status: "sent",
      });
    }
    return result;
  }

  logInfo(`Queueing "${emailType}" to ${to}`, { action: "sendEmail" });

  let serviceClient: ReturnType<typeof createServiceClient> | undefined;
  let emailLogId: string | undefined;

  try {
    const html = await render(react, { pretty: false });

    // Write email_log at queue time so we have a record even if delivery fails
    serviceClient = createServiceClient();
    const client = serviceClient;
    // Retried because this is an HTTPS call that can lose its pooled connection
    // mid-flight; a TLS reset here is not an application failure
    // (WAFFLES-ADMIN-78).
    //
    // The id is generated here, not by the database, so the retry is idempotent:
    // a TLS reset can drop the response after the row commits, and a plain
    // insert would then write a second row that nothing ever updates.
    const logRowId = randomUUID();
    const { data: emailLog, error: logInsertError } = await retryOnTransientError(() =>
      client
        .from("email_logs")
        .upsert({
          id: logRowId,
          user_id: memberId,
          email_type: emailType,
          broadcast_id: broadcastId,
          subject,
          recipient_email: to,
          template_id: templateId ?? emailType,
          template_variables: (templateVariables ?? {}) as Record<string, string>,
          status: "queued",
          sent_at: null,
        })
        .select("id")
        .single(),
    );

    if (logInsertError) {
      // Continue sending either way — email delivery matters more than tracking.
      // An exhausted transient retry costs us the delivery-status row, not the
      // email, so it's a warning; anything else is a real defect.
      if (isTransientSupabaseError(logInsertError)) {
        logWarning(`Transient failure writing email_logs for "${emailType}"; sending without delivery tracking`, {
          action: "sendEmail.logInsert",
          extra: { emailType, error: logInsertError.message },
        });
      } else {
        logError(logInsertError, {
          action: "sendEmail.logInsert",
          extra: { emailType, error: logInsertError.message },
        });
      }
    }
    emailLogId = emailLog?.id;

    const emailPayload = {
      type: "email" as const,
      from: getDefaultFrom(),
      to,
      subject,
      html,
      emailType,
      ...(memberId && { memberId }),
      ...(broadcastId && { broadcastId }),
      ...(replyTo && { replyTo }),
      ...(emailLogId && { emailLogId }),
      ...(attachments && {
        attachments: attachments.map((a) => ({
          filename: a.filename,
          content: Buffer.isBuffer(a.content) ? a.content.toString("base64") : a.content,
          ...(a.contentType && { contentType: a.contentType }),
        })),
      }),
    };

    // SES Lambda doesn't support attachments — those always go via pgmq → Resend.
    const useSes = process.env.EMAIL_PROVIDER === "ses" && !attachments?.length;

    if (useSes) {
      try {
        const { publishEmailJob: publishViaSqs } = await import("./sqs-client");
        await publishViaSqs(emailPayload);
      } catch (sqsError) {
        // Degrade gracefully to pgmq/Resend when AWS is unavailable.
        const [local = "", domain = "unknown"] = to.split("@");
        const redactedTo = `${local.slice(0, 2)}***@${domain}`;
        logError(sqsError, { action: "sendEmail.sqs.fallback", extra: { emailType, to: redactedTo } });
        const { publishEmailJob } = await import("@/lib/queue/email-queue");
        await publishEmailJob(emailPayload);
      }
    } else {
      const { publishEmailJob } = await import("@/lib/queue/email-queue");
      await publishEmailJob(emailPayload);
    }

    return { success: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (serviceClient && emailLogId) {
      const { error: statusUpdateError } = await serviceClient
        .from("email_logs")
        .update({ status: "failed", error: message })
        .eq("id", emailLogId);

      if (statusUpdateError) {
        logError(statusUpdateError, {
          action: "sendEmail.markFailed",
          extra: { emailLogId, emailType, error: statusUpdateError.message },
        });
      }
    }
    if (isSelfHealingEnqueueFailure(error, emailLogId, templateId ?? emailType)) {
      // Axiom only — the email-retry cron re-sends this log row, so paging on a
      // transport blip is noise (WAFFLES-ADMIN-7D).
      logWarning(message, {
        action: "sendEmail.queue.transient",
        extra: { emailLogId, emailType, templateId: templateId ?? emailType },
      });
    } else {
      logError(error, { action: "sendEmail.queue", extra: { emailType, to } });
    }
    return { success: false, error: message };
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
