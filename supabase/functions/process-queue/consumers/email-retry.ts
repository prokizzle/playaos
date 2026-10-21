// Cross-boundary retry recording (PLA-936). The email queue consumer runs as a Deno edge
// function and cannot import @playa-os/portal-data (Node), so a failed send is recorded
// directly into `email_retries` via the service-role client. The retry cron
// (processDueRetries) then re-sends the stored HTML on its backoff schedule.

// Minimal structural type for the subset of the Supabase client used here — declaring it
// locally (instead of importing the URL type) keeps this file unit-testable under vitest.
export interface RetryInsertClient {
  from(table: string): {
    insert(row: Record<string, unknown>): PromiseLike<{ error: unknown }>;
  };
}

export interface RecordEmailRetryParams {
  orgId: string;
  to: string;
  subject: string;
  html: string;
  emailType: string;
  errorMessage: string;
  replyTo?: string;
}

// First backoff step (mirrors RETRY_BACKOFF_MS[0] in retry-config); the cron applies the
// full 6-step schedule from retry_count on each subsequent attempt.
const FIRST_RETRY_DELAY_MS = 60_000;

/**
 * Record a failed consumer send as a `pending` email_retries row so the retry cron re-sends
 * the stored content. Returns true when the row was persisted (the caller may ack the queue
 * message), false on a write error (the caller should rethrow so pgmq redelivers / DLQs).
 */
export async function recordEmailRetry(supabase: RetryInsertClient, params: RecordEmailRetryParams): Promise<boolean> {
  // ±50% jitter (mirrors retry-config.getBackoffDelay) so a systemic consumer/provider
  // failure doesn't enqueue a synchronized retry burst (thundering herd).
  const delayMs = Math.floor(FIRST_RETRY_DELAY_MS * (0.5 + Math.random()));
  const nextRetryAt = new Date(Date.now() + delayMs).toISOString();

  const { error } = await supabase.from("email_retries").insert({
    org_id: params.orgId,
    // Normalize (lower+trim) to match suppression + the case-insensitive SES-event
    // correlation, so a retry row can't be missed or duplicated by case/whitespace.
    recipient_address: params.to.trim().toLowerCase(),
    subject: params.subject,
    ...(params.replyTo ? { reply_to: params.replyTo } : {}),
    html: params.html,
    email_type: params.emailType,
    status: "pending",
    retry_count: 0,
    next_retry_at: nextRetryAt,
    last_smtp_message: params.errorMessage,
  });

  if (error) {
    console.error("email_retries insert failed (consumer send failure not recorded):", error);
    return false;
  }
  return true;
}

export interface HandleSendFailureParams {
  loggable: boolean;
  orgId: string;
  to: string;
  subject: string;
  html: string;
  emailType: string;
  replyTo?: string;
}

/**
 * Decide how to handle a failed consumer send. Records a durable retry row and returns true
 * (caller acks the queue message) for attributable sends that carry re-sendable content;
 * returns false when there is nothing durable to record OR the retry insert itself failed,
 * in which case the caller rethrows so pgmq redelivers / dead-letters — never acking a lost
 * message.
 */
export async function handleSendFailure(
  supabase: RetryInsertClient,
  params: HandleSendFailureParams,
  error: unknown,
): Promise<boolean> {
  if (!params.loggable || typeof params.html !== "string" || params.html.length === 0) {
    return false;
  }
  const errorMessage = error instanceof Error ? error.message : String(error);
  return recordEmailRetry(supabase, {
    orgId: params.orgId,
    to: params.to,
    subject: params.subject,
    html: params.html,
    emailType: params.emailType,
    replyTo: params.replyTo,
    errorMessage,
  });
}
