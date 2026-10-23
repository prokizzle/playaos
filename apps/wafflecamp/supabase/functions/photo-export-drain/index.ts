import { legacyWriteFreezeResponse } from "../_shared/legacy-write-freeze.ts";

import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2";

import {
  buildMemberPhotoZip,
  listMemberPhotoRows,
  parseMemberPhotoFilters,
} from "../_shared/member-photo-export.ts";

const MAX_MESSAGES_PER_RUN = 1;
const MAX_QUEUE_READ_COUNT = 3;
const PROCESSING_TIMEOUT_MS = 2 * 60 * 60 * 1000;
const LOCK_KEY = "photo-export-drain";
const LOCK_LEASE_SECONDS = Math.ceil(PROCESSING_TIMEOUT_MS / 1000);
const POSTGRES_BIGINT_MIN = -(2n ** 63n);
const POSTGRES_BIGINT_MAX = 2n ** 63n - 1n;
const textEncoder = new TextEncoder();

function timingSafeStringEqual(left: string, right: string): boolean {
  const leftBytes = textEncoder.encode(left);
  const rightBytes = textEncoder.encode(right);
  // CRON_SECRET is a fixed deployment secret; mismatched lengths can fail fast.
  if (leftBytes.length !== rightBytes.length) return false;

  let mismatch = 0;
  for (let index = 0; index < leftBytes.length; index++) {
    mismatch |= leftBytes[index] ^ rightBytes[index];
  }
  return mismatch === 0;
}

interface PhotoExportJob {
  type: "member_photo_export";
  jobId: string;
  attempt?: number;
}

interface QueueMessage {
  msg_id: string;
  read_ct: number;
  message: unknown;
}

function parseQueueId(value: unknown): string | null {
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    const parsed = BigInt(value);
    return parsed >= POSTGRES_BIGINT_MIN && parsed <= POSTGRES_BIGINT_MAX
      ? value
      : null;
  }
  if (typeof value === "bigint") {
    return value >= POSTGRES_BIGINT_MIN && value <= POSTGRES_BIGINT_MAX
      ? value.toString()
      : null;
  }
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return String(value);
  }
  return null;
}

function parseQueueInteger(value: unknown): number | null {
  const parsed = typeof value === "number"
    ? value
    : typeof value === "string"
    ? Number(value)
    : Number.NaN;
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function parseQueueMessages(value: unknown): QueueMessage[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const msgId = parseQueueId(record.msg_id);
    const readCt = parseQueueInteger(record.read_ct);
    if (msgId === null || readCt === null) {
      return [];
    }
    return [{ msg_id: msgId, read_ct: readCt, message: record.message }];
  });
}

async function deleteQueueMessage(
  supabase: SupabaseClient,
  msgId: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("photo_export_queue_delete", {
    msg_id: msgId,
  });
  if (error) {
    console.error(
      `[photo-export-drain] Failed to delete queue msg ${msgId}:`,
      error,
    );
    return false;
  }
  return data === true;
}

async function markJobFailed(
  supabase: SupabaseClient,
  jobId: string,
  message: string,
) {
  const { error } = await supabase
    .from("photo_export_jobs")
    .update({
      status: "failed",
      error_message: message,
      completed_at: new Date().toISOString(),
    })
    .eq("id", jobId);
  if (error) {
    console.error(
      `[photo-export-drain] Failed to mark job ${jobId} failed:`,
      error,
    );
  }
}

async function resetJobForRetry(
  supabase: SupabaseClient,
  jobId: string,
  message: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("photo_export_jobs")
    .update({
      status: "queued",
      error_message: message,
      started_at: null,
      completed_at: null,
    })
    .eq("id", jobId)
    .eq("status", "processing")
    .select("id")
    .maybeSingle();
  if (error) {
    console.error(
      `[photo-export-drain] Failed to requeue job ${jobId}:`,
      error,
    );
    return false;
  }
  if (!data) {
    console.warn(
      `[photo-export-drain] Skipped requeue for job ${jobId}; status changed before retry replacement`,
    );
    return false;
  }
  return true;
}

async function deleteQueueMessageIfJobSettled(
  supabase: SupabaseClient,
  jobId: string,
  msgId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("photo_export_jobs")
    .select("status")
    .eq("id", jobId)
    .maybeSingle();
  if (error) {
    console.error(
      `[photo-export-drain] Failed to inspect job ${jobId} after retry reset race:`,
      error,
    );
    return;
  }
  if (!data || data.status === "completed" || data.status === "failed") {
    await deleteQueueMessage(supabase, msgId);
    return;
  }
  console.warn(
    `[photo-export-drain] Leaving queue msg ${msgId} for job ${jobId}; current status is ${data.status}`,
  );
}

async function replaceQueueMessageForRetry(
  supabase: SupabaseClient,
  msgId: string,
  job: PhotoExportJob,
  nextAttempt: number,
): Promise<boolean> {
  const { error } = await supabase.rpc("photo_export_queue_retry", {
    old_msg_id: msgId,
    payload: {
      type: "member_photo_export",
      jobId: job.jobId,
      attempt: nextAttempt,
    },
  });
  if (error) {
    console.error(
      `[photo-export-drain] Failed to replace queue msg ${msgId} for retry of job ${job.jobId}:`,
      error,
    );
    return false;
  }
  return true;
}

function isNonRetryableExportError(message: string): boolean {
  return (
    message.startsWith("Photo export is too large") ||
    message.startsWith("ZIP32 ") ||
    message.startsWith("ZIP entry path ")
  );
}

async function processMessage(
  supabase: SupabaseClient,
  msg: QueueMessage,
): Promise<void> {
  const job = msg.message && typeof msg.message === "object"
    ? (msg.message as Partial<PhotoExportJob>)
    : null;
  if (
    !job || job.type !== "member_photo_export" || typeof job.jobId !== "string"
  ) {
    console.error(`[photo-export-drain] Invalid job for msg ${msg.msg_id}`);
    await deleteQueueMessage(supabase, msg.msg_id);
    return;
  }

  try {
    const { data: claimedJob, error: claimError } = await supabase
      .from("photo_export_jobs")
      .update({
        status: "processing",
        started_at: new Date().toISOString(),
        error_message: null,
      })
      .eq("id", job.jobId)
      .eq("status", "queued")
      .select("id, filters")
      .maybeSingle();

    if (claimError) throw claimError;

    if (!claimedJob) {
      const { data: existingJob, error: existingError } = await supabase
        .from("photo_export_jobs")
        .select("status, started_at")
        .eq("id", job.jobId)
        .maybeSingle();
      if (existingError) throw existingError;
      if (
        !existingJob || ["completed", "failed"].includes(existingJob.status)
      ) {
        await deleteQueueMessage(supabase, msg.msg_id);
        return;
      }
      const startedAt = existingJob?.started_at
        ? new Date(existingJob.started_at).getTime()
        : null;
      const processingTimedOut = startedAt !== null &&
        Date.now() - startedAt > PROCESSING_TIMEOUT_MS;
      // Defer failing timed-out jobs until queue visibility retries are exhausted.
      if (
        existingJob?.status === "processing" && processingTimedOut &&
        msg.read_ct >= MAX_QUEUE_READ_COUNT
      ) {
        await markJobFailed(
          supabase,
          job.jobId,
          "Photo export worker timed out",
        );
        await deleteQueueMessage(supabase, msg.msg_id);
      } else if (existingJob?.status === "processing") {
        console.log(
          `[photo-export-drain] Job ${job.jobId} is already processing; skipping msg ${msg.msg_id} read ${msg.read_ct}/${MAX_QUEUE_READ_COUNT}`,
        );
      }
      return;
    }

    const filters = parseMemberPhotoFilters(claimedJob.filters);
    if (!filters) {
      throw new Error("Photo export job has invalid filters");
    }
    const members = await listMemberPhotoRows(supabase, filters);
    const { error: totalMembersError } = await supabase
      .from("photo_export_jobs")
      .update({ total_members: members.length })
      .eq("id", job.jobId);
    if (totalMembersError) throw totalMembersError;

    const { zipBytes, photosExported, missingPhotos, failedPhotos } =
      await buildMemberPhotoZip(supabase, members);
    const date = new Date().toISOString().slice(0, 10);
    const fileName = `wafflecamp-member-photos-${date}-${
      job.jobId.slice(0, 8)
    }.zip`;
    const storagePath = `${job.jobId}/${fileName}`;
    const { error: uploadError } = await supabase.storage.from("photo-exports")
      .upload(storagePath, zipBytes, {
        contentType: "application/zip",
        upsert: true,
      });
    if (uploadError) throw uploadError;

    const { error: updateError } = await supabase
      .from("photo_export_jobs")
      .update({
        status: "completed",
        photos_exported: photosExported,
        missing_photos: missingPhotos,
        failed_photos: failedPhotos,
        storage_path: storagePath,
        file_name: fileName,
        completed_at: new Date().toISOString(),
      })
      .eq("id", job.jobId);
    if (updateError) throw updateError;

    await deleteQueueMessage(supabase, msg.msg_id);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Photo export failed";
    console.error(`[photo-export-drain] Job ${job.jobId} failed:`, message);
    const attempt = Math.max(
      msg.read_ct,
      typeof job.attempt === "number" ? job.attempt : 1,
    );
    // Use the highest observed counter so either queue redelivery or explicit retry attempts can stop the job.
    if (isNonRetryableExportError(message) || attempt >= MAX_QUEUE_READ_COUNT) {
      await markJobFailed(supabase, job.jobId, message);
      await deleteQueueMessage(supabase, msg.msg_id);
    } else {
      if (!(await resetJobForRetry(supabase, job.jobId, message))) {
        await deleteQueueMessageIfJobSettled(supabase, job.jobId, msg.msg_id);
        return;
      }
      if (
        !(await replaceQueueMessageForRetry(
          supabase,
          msg.msg_id,
          job as PhotoExportJob,
          attempt + 1,
        ))
      ) {
        console.warn(
          `[photo-export-drain] Retry replacement failed for job ${job.jobId} msg ${msg.msg_id}`,
        );
        return;
      }
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  }

  const frozen = legacyWriteFreezeResponse(Deno.env.get("LEGACY_WRITE_FREEZE"));
  if (frozen) return frozen;

  const authHeader = req.headers.get("Authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  const cronSecret = Deno.env.get("CRON_SECRET");
  if (!token || !cronSecret || !timingSafeStringEqual(token, cronSecret)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
    Deno.env.get("SUPABASE_SECRET_KEY");
  if (!supabaseUrl || !serviceKey) {
    return new Response(JSON.stringify({ error: "Server misconfigured" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const lockOwner = crypto.randomUUID();
  const { data: lockRows, error: lockError } = await supabase.rpc(
    "try_acquire_sync_lock",
    {
      p_key: LOCK_KEY,
      p_owner: lockOwner,
      p_lease_seconds: LOCK_LEASE_SECONDS,
    },
  );
  if (lockError) {
    console.error("[photo-export-drain] Failed to acquire lock:", lockError);
    return new Response(JSON.stringify({ error: "Failed to acquire lock" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
  const lockAcquired = Array.isArray(lockRows)
    ? lockRows.length > 0
    : !!lockRows;
  if (!lockAcquired) {
    return new Response(JSON.stringify({ processed: 0, skipped: "locked" }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const { data: messages, error: readError } = await supabase.rpc(
      "photo_export_queue_read",
      {
        n: MAX_MESSAGES_PER_RUN,
      },
    );
    if (readError) {
      console.error("[photo-export-drain] Failed to read queue:", readError);
      return new Response(JSON.stringify({ error: readError.message }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    const msgs = parseQueueMessages(messages ?? []);
    for (const msg of msgs) {
      await processMessage(supabase, msg);
    }

    return new Response(JSON.stringify({ processed: msgs.length }), {
      headers: { "Content-Type": "application/json" },
    });
  } finally {
    const { error: releaseError } = await supabase.rpc("release_sync_lock", {
      p_key: LOCK_KEY,
      p_owner: lockOwner,
    });
    if (releaseError) {
      console.error(
        "[photo-export-drain] Failed to release lock:",
        releaseError,
      );
    }
  }
});
