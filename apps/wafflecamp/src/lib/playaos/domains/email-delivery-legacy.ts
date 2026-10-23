import { invalidate } from "@/lib/cache/invalidate";
import { RETRY_ALL_LIMIT } from "@/lib/email/retry-config";
import { canRetry, executeRetry, type RetryableLog } from "@/lib/email/retry-executor";
import { isPermanentEmailFailure } from "@/lib/email/retry-failures";
import { getRetryableTemplateIds } from "@/lib/email/retry-registry";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { ADMIN_LEVEL_ROLES, requireProfileRole } from "@/lib/queries";
import { createServiceClient } from "@/lib/supabase/server";

const RETRYABLE_STATUSES = ["failed", "queued"] as const;

/**
 * Retry a single failed or stuck-queued email by re-rendering from stored
 * template variables and re-queuing through the normal send pipeline.
 */
export async function retryEmail(emailLogId: string) {
  const user = await requireAuth();
  const supabase = createServiceClient();
  await requireProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);

  const { data: log, error: fetchError } = await supabase
    .from("email_logs")
    .select("id, status, template_id, template_variables, recipient_email, user_id, email_type")
    .eq("id", emailLogId)
    .single();

  if (fetchError || !log) throw new Error("Email log entry not found");
  if (!RETRYABLE_STATUSES.includes(log.status as (typeof RETRYABLE_STATUSES)[number])) {
    throw new Error("Only failed or queued emails can be retried");
  }
  if (!canRetry(log)) throw new Error("Email not eligible for retry");

  await executeRetry(log as RetryableLog, supabase);
  invalidate.adminEmailDelivery();
}

/**
 * Retry all retryable failed and stuck-queued emails in one action.
 * Returns counts of succeeded and skipped (no renderer or missing data).
 */
export async function retryAllFailed() {
  const user = await requireAuth();
  const supabase = createServiceClient();
  await requireProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);

  const { data: logs, error: fetchError } = await supabase
    .from("email_logs")
    .select("id, status, template_id, template_variables, recipient_email, user_id, email_type, error")
    .in("status", ["failed", "queued"])
    .in("template_id", getRetryableTemplateIds())
    .not("recipient_email", "is", null)
    .order("sent_at", { ascending: true })
    .limit(RETRY_ALL_LIMIT);

  if (fetchError) throw new Error(`Failed to fetch emails: ${fetchError.message}`);
  if (!logs || logs.length === 0) return { retried: 0, skipped: 0 };

  const retryable = logs.filter((l) => !isPermanentEmailFailure(l.error) && canRetry(l));
  const skippedCount = logs.length - retryable.length;

  const results = await Promise.allSettled(retryable.map((log) => executeRetry(log as RetryableLog, supabase)));

  let retried = 0;
  let skipped = skippedCount;
  for (const result of results) {
    if (result.status === "fulfilled") {
      retried++;
    } else {
      logError(result.reason, { action: "retryAllFailed" });
      skipped++;
    }
  }

  invalidate.adminEmailDelivery();
  return { retried, skipped };
}

/**
 * Dismiss a stuck queued email — marks it as failed so it clears from the
 * queued count and shows in failed instead. Use when messages were lost in
 * transit (e.g. SES pipeline outage) and cannot be automatically retried.
 */
export async function dismissQueuedEmail(emailLogId: string) {
  const user = await requireAuth();
  const supabase = createServiceClient();
  await requireProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);

  const { error, data } = await supabase
    .from("email_logs")
    .update({ status: "failed", error: "Dismissed: stuck in queued state (pipeline issue)" })
    .eq("id", emailLogId)
    .eq("status", "queued")
    .select("id");

  if (error) throw new Error(`Failed to dismiss email: ${error.message}`);
  if (!data || data.length === 0) throw new Error("Email not found or no longer in queued state");

  invalidate.adminEmailDelivery();
}
