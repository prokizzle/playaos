import { requireEmailType } from "@/lib/contracts/emails";
import { sendEmail } from "@/lib/email/client";
import { isRetryable, rerenderEmail } from "@/lib/email/retry-registry";
import { logError } from "@/lib/errors/logger";
import type { createServiceClient } from "@/lib/supabase/server";

export type RetryableLog = {
  id: string;
  status: string;
  template_id: string | null;
  template_variables: Record<string, unknown> | null;
  recipient_email: string | null;
  user_id: string | null;
  email_type: string;
};

export type SupabaseServiceClient = ReturnType<typeof createServiceClient>;

const RETRYING_STATUS = "retrying";

/** Returns true when a log entry can be auto-retried. */
export function canRetry(log: Pick<RetryableLog, "template_id" | "recipient_email">): boolean {
  return isRetryable(log.template_id) && typeof log.recipient_email === "string" && log.recipient_email.trim() !== "";
}

/**
 * Re-renders and re-sends a failed or queued email, marking the original log
 * as "retried" so it shows as a neutral success badge rather than an error.
 *
 * Throws on any failure so callers can decide whether to skip or surface the error.
 */
export async function executeRetry(log: RetryableLog, supabase: SupabaseServiceClient): Promise<void> {
  if (!log.template_id) {
    throw new Error(
      "This email has no stored template ID. It cannot be retried automatically — please resend manually.",
    );
  }
  if (!log.recipient_email) {
    throw new Error("This email log has no recipient address. Cannot retry.");
  }

  const variables = (log.template_variables ?? {}) as Record<string, unknown>;
  const { subject, react } = await rerenderEmail(log.template_id, variables);
  requireEmailType(log.email_type);

  const { data: claimed, error: claimError } = await supabase
    .from("email_logs")
    .update({ status: RETRYING_STATUS, error: null })
    .eq("id", log.id)
    .eq("status", log.status)
    .select("id");
  if (claimError) throw new Error(`Failed to claim email for retry: ${claimError.message}`);
  if (!claimed || claimed.length === 0) {
    throw new Error("Email retry already claimed or status changed");
  }

  try {
    const sendResult = await sendEmail({
      to: log.recipient_email,
      subject,
      react,
      memberId: log.user_id ?? undefined,
      emailType: log.email_type,
      templateId: log.template_id,
      templateVariables: variables,
    });

    if (!sendResult.success) {
      throw new Error(sendResult.error ?? "Failed to queue retry email");
    }
  } catch (error) {
    const { data: rolledBack, error: rollbackError } = await supabase
      .from("email_logs")
      .update({
        status: log.status,
        error: error instanceof Error ? error.message : "Failed to queue retry email",
      })
      .eq("id", log.id)
      .eq("status", RETRYING_STATUS)
      .select("id");
    if (rollbackError || !rolledBack || rolledBack.length === 0) {
      logError(rollbackError ?? new Error("Email retry rollback matched no rows"), {
        action: "executeRetry.rollback",
        extra: { emailLogId: log.id },
      });
    }
    throw error;
  }

  const { data: marked, error: markError } = await supabase
    .from("email_logs")
    .update({ status: "retried", error: "Superseded by a new send" })
    .eq("id", log.id)
    .eq("status", RETRYING_STATUS)
    .select("id");
  if (markError) throw new Error(`Failed to mark original email as retried: ${markError.message}`);
  if (!marked || marked.length === 0) throw new Error("Email retry claim was lost before completion");
}
