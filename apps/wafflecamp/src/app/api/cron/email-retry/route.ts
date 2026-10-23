import { type NextRequest, NextResponse } from "next/server";

import { canRetry, executeRetry, type RetryableLog } from "@/lib/email/retry-executor";
import { isPermanentEmailFailure } from "@/lib/email/retry-failures";
import { getRetryableTemplateIds } from "@/lib/email/retry-registry";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { skipCronEmailsInPreview, skipCronForPlayaosBackend } from "../guard";

// Emails stuck in "queued" for longer than this are considered lost in transit.
// 15 min gives the pull-based drain time to process a normal backlog before we assume the queue message was lost.
const STUCK_QUEUED_MINUTES = 15;
// Failed emails older than this are eligible for auto-retry (avoids re-hammering transient failures)
const RETRY_FAILED_MINUTES = 30;
// Cap per run to stay within the 300s function timeout
const MAX_PER_RUN = 20;

export async function GET(request: NextRequest) {
  const skip = skipCronEmailsInPreview("cron:email-retry");
  if (skip) return skip;

  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret) {
    logError("CRON_SECRET not configured", { action: "cron:email-retry" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const backendSkip = skipCronForPlayaosBackend("cron:email-retry");
  if (backendSkip) return backendSkip;

  const supabase = createServiceClient();
  const now = new Date();
  const stuckQueuedCutoff = new Date(now.getTime() - STUCK_QUEUED_MINUTES * 60 * 1000).toISOString();
  const failedCutoff = new Date(now.getTime() - RETRY_FAILED_MINUTES * 60 * 1000).toISOString();

  // Fetch stale queued AND old failed emails in one query using OR filter.
  // created_at reflects queue time even while sent_at stays null until provider handoff succeeds.
  const { data: candidates, error: fetchError } = await supabase
    .from("email_logs")
    .select(
      "id, status, template_id, template_variables, recipient_email, user_id, email_type, sent_at, created_at, error",
    )
    .or(`and(status.eq.queued,created_at.lt.${stuckQueuedCutoff}),and(status.eq.failed,created_at.lt.${failedCutoff})`)
    .in("template_id", getRetryableTemplateIds())
    .not("recipient_email", "is", null)
    .order("created_at", { ascending: true })
    .limit(MAX_PER_RUN);

  if (fetchError) {
    logError(fetchError, { action: "cron:email-retry.fetch" });
    return NextResponse.json({ error: fetchError.message }, { status: 500 });
  }

  const retryable = (candidates ?? []).filter((l) => !isPermanentEmailFailure(l.error) && canRetry(l));
  const skippedCount = (candidates ?? []).length - retryable.length;

  const results = await Promise.allSettled(retryable.map((log) => executeRetry(log as RetryableLog, supabase)));

  let retried = 0;
  let skipped = skippedCount;
  for (const result of results) {
    if (result.status === "fulfilled") {
      retried++;
    } else {
      logError(result.reason, { action: "cron:email-retry" });
      skipped++;
    }
  }

  return NextResponse.json({ retried, skipped });
}
