import { logError } from "@/lib/errors/logger";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { createServiceClient } from "@/lib/supabase/server";
import { DEFAULT_TRANSIENT_RETRY_DELAYS_MS, retryOnTransientError } from "@/lib/supabase/transient";
import type { Json } from "@/types/database";

export type EmailJob = {
  type: "email";
  from: string;
  to: string;
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  attachments?: Array<{ content: string; filename: string; contentType?: string }>;
  memberId?: string;
  emailType: string;
  broadcastId?: string;
  /** ID of the email_logs row — passed to email-drain for delivery status tracking */
  emailLogId?: string;
};

export async function publishEmailJob(job: EmailJob): Promise<void> {
  // email_queue_send is a legacy-database pgmq queue; deferred under PlayaOS.
  assertLegacyBackend("Legacy email queue (pgmq email_send)");
  const supabase = createServiceClient();

  const { error } = await retryOnTransientError(
    () => supabase.rpc("email_queue_send", { payload: job as unknown as Json }),
    DEFAULT_TRANSIENT_RETRY_DELAYS_MS,
  );
  if (!error) return;

  throw new Error(`Failed to enqueue ${job.emailType} to email_send: ${error.message ?? "unknown error"}`, {
    cause: error,
  });
}

export function publishEmailJobFireAndForget(job: EmailJob): void {
  publishEmailJob(job).catch((err) => {
    logError(err, { action: "publishEmailJobFireAndForget", extra: { emailType: job.emailType } });
  });
}
