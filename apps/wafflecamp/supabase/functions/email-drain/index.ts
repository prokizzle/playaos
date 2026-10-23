// Edge Function: email-drain
// Pull-based consumer for the pgmq `email_send` queue.
//
// Invoked by Supabase Cron every minute (see migration 00249_email_drain_cron.sql).
// Each run reads up to MAX_MESSAGES_PER_RUN messages, sends via Resend, then
// deletes each successfully-sent message from the queue.
//
// Auth: Authorization: Bearer <CRON_SECRET>
//   Set CRON_SECRET as a Supabase Function secret (same value as Vercel CRON_SECRET):
//   supabase secrets set CRON_SECRET=<your-secret>
//
// Ack / nack:
//   Success → delete message from queue
//   Resend 4xx (permanent) → mark log failed + delete (won't succeed on retry)
//   Resend 5xx / network error below retry limit → leave log queued and keep message for retry
//   Resend 5xx / network error at retry limit → mark log failed + delete

import { legacyWriteFreezeResponse } from "../_shared/legacy-write-freeze.ts";

import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2";

const RESEND_RATE_LIMIT_DELAY_MS = 600;
const RESEND_TIMEOUT_MS = 10_000;
const MAX_MESSAGES_PER_RUN = 5;
// After this many queue reads, treat the message as permanently failed and delete it
const MAX_QUEUE_READ_COUNT = 5;
const POSTGRES_BIGINT_MIN = -(2n ** 63n);
const POSTGRES_BIGINT_MAX = 2n ** 63n - 1n;

type EdgeSupabaseClient = SupabaseClient;

interface EmailJob {
  type: "email";
  from: string;
  to: string;
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  attachments?: Array<
    { content: string; filename: string; contentType?: string }
  >;
  memberId?: string;
  emailType: string;
  broadcastId?: string;
  emailLogId?: string;
}

interface QueueMessage {
  msg_id: string;
  read_ct: number;
  enqueued_at: string;
  vt: string;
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
    if (!item || typeof item !== "object") {
      console.warn("[email-drain] Dropping invalid queue item");
      return [];
    }
    const record = item as Record<string, unknown>;
    const msgId = parseQueueId(record.msg_id);
    const readCt = parseQueueInteger(record.read_ct);
    if (msgId === null || readCt === null) {
      console.warn(
        `[email-drain] Dropping queue item with invalid msg_id/read_ct types msg_id=${typeof record
          .msg_id} read_ct=${typeof record.read_ct}`,
      );
      return [];
    }

    return [
      {
        msg_id: msgId,
        read_ct: readCt,
        enqueued_at: typeof record.enqueued_at === "string"
          ? record.enqueued_at
          : "",
        vt: typeof record.vt === "string" ? record.vt : "",
        message: record.message,
      },
    ];
  });
}

function getEmailLogId(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const emailLogId = (value as Record<string, unknown>).emailLogId;
  return typeof emailLogId === "string" ? emailLogId : undefined;
}

function asEmailJobCandidate(value: unknown): Partial<EmailJob> | null {
  return value && typeof value === "object"
    ? (value as Partial<EmailJob>)
    : null;
}

function redactEmail(email: string): string {
  const [local = "", domain = "unknown"] = email.split("@");
  return `${local.slice(0, 2)}***@${domain}`;
}

async function markLogFailed(
  emailLogId: string | undefined,
  errMsg: string,
  supabase: EdgeSupabaseClient,
  msgId: string,
): Promise<void> {
  if (!emailLogId) return;
  try {
    const { error } = await supabase
      .from("email_logs")
      .update({ status: "failed", error: errMsg })
      .eq("id", emailLogId);
    if (error) {
      console.error(
        `[email-drain] Failed to update email_log for msg ${msgId}:`,
        error,
      );
    }
  } catch (dbErr) {
    console.error(
      `[email-drain] Failed to update email_log for msg ${msgId}:`,
      dbErr,
    );
  }
}

async function deleteQueueMessage(
  supabase: EdgeSupabaseClient,
  msgId: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("email_queue_delete", {
    msg_id: msgId,
  });
  if (error) {
    console.error(`[email-drain] Failed to delete queue msg ${msgId}:`, error);
    return false;
  }
  if (data === false) {
    console.error(`[email-drain] Queue delete returned false for msg ${msgId}`);
    return false;
  }
  return true;
}

// Statuses that mean the email was already handled — skip re-sending the queue message.
// Includes retrying/retried so an in-flight auto-retry doesn't race with the drain.
const TERMINAL_STATUSES = new Set(["sent", "retrying", "retried"]);

async function isAlreadyHandled(
  emailLogId: string | undefined,
  supabase: EdgeSupabaseClient,
  msgId: string,
): Promise<boolean> {
  if (!emailLogId) return false;
  const { data, error } = await supabase.from("email_logs").select("status").eq(
    "id",
    emailLogId,
  ).maybeSingle();
  if (error) {
    console.error(
      `[email-drain] Failed to check email_log status for msg ${msgId}:`,
      error,
    );
    return false;
  }
  return TERMINAL_STATUSES.has(data?.status ?? "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      },
    });
  }

  const frozen = legacyWriteFreezeResponse(Deno.env.get("LEGACY_WRITE_FREEZE"));
  if (frozen) return frozen;

  const authHeader = req.headers.get("Authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  const cronSecret = Deno.env.get("CRON_SECRET");
  if (!token || !cronSecret || token !== cronSecret) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
    Deno.env.get("SUPABASE_SECRET_KEY");
  if (!supabaseUrl || !serviceKey) {
    console.error("[email-drain] Missing SUPABASE_URL or service role key");
    return new Response(JSON.stringify({ error: "Server misconfigured" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  if (!resendApiKey) {
    console.error("[email-drain] RESEND_API_KEY not configured");
    return new Response(
      JSON.stringify({ error: "RESEND_API_KEY not configured" }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  const supabase = createClient(supabaseUrl, serviceKey);

  // Pull up to MAX_MESSAGES_PER_RUN messages from the queue
  const { data: messages, error: readError } = await supabase
    .rpc("email_queue_read", { n: MAX_MESSAGES_PER_RUN });

  if (readError) {
    console.error("[email-drain] Failed to read from queue:", readError);
    return new Response(JSON.stringify({ error: readError.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const msgs = parseQueueMessages(messages ?? []);
  if (msgs.length === 0) {
    return new Response(JSON.stringify({ sent: 0, failed: 0 }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  console.log(`[email-drain] Processing ${msgs.length} messages`);

  let sent = 0;
  let failed = 0;

  for (const { msg_id, read_ct, message } of msgs) {
    const jobCandidate = asEmailJobCandidate(message);
    if (!jobCandidate || jobCandidate.type !== "email") {
      console.error(
        `[email-drain] Unknown job type for msg ${msg_id}:`,
        jobCandidate?.type,
      );
      await markLogFailed(
        getEmailLogId(message),
        "Unsupported job type",
        supabase,
        msg_id,
      );
      await deleteQueueMessage(supabase, msg_id);
      failed++;
      continue;
    }

    if (
      typeof jobCandidate.to !== "string" ||
      typeof jobCandidate.from !== "string" ||
      typeof jobCandidate.subject !== "string" ||
      typeof jobCandidate.emailType !== "string"
    ) {
      console.error(`[email-drain] Invalid job fields for msg ${msg_id}`);
      await markLogFailed(
        getEmailLogId(message),
        "Invalid job fields",
        supabase,
        msg_id,
      );
      await deleteQueueMessage(supabase, msg_id);
      failed++;
      continue;
    }

    const job = jobCandidate as EmailJob;

    console.log(
      `[email-drain] Processing msg ${msg_id}: ${job.emailType} → ${
        redactEmail(job.to)
      }`,
    );

    if (await isAlreadyHandled(job.emailLogId, supabase, msg_id)) {
      console.log(
        `[email-drain] Msg ${msg_id} already handled; deleting stale queue message`,
      );
      if (!(await deleteQueueMessage(supabase, msg_id))) {
        failed++;
      }
      continue;
    }

    // Rate-limit: deliberate delay caps throughput at ~1.5/sec (under Resend's 2/sec limit)
    await new Promise((r) => setTimeout(r, RESEND_RATE_LIMIT_DELAY_MS));

    const emailPayload: Record<string, unknown> = {
      from: job.from,
      to: job.to,
      subject: job.subject,
      ...(job.html ? { html: job.html } : { text: job.text ?? "" }),
      ...(job.replyTo && { reply_to: job.replyTo }),
      ...(job.attachments && {
        attachments: job.attachments.map((a) => ({
          content: a.content,
          filename: a.filename,
          ...(a.contentType && { content_type: a.contentType }),
        })),
      }),
    };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), RESEND_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(emailPayload),
        signal: controller.signal,
      });
    } catch (fetchErr) {
      clearTimeout(timeout);
      const errMsg = fetchErr instanceof Error
        ? fetchErr.message
        : "Network error";
      console.error(`[email-drain] Fetch failed for msg ${msg_id}:`, errMsg);
      if (read_ct >= MAX_QUEUE_READ_COUNT) {
        console.error(
          `[email-drain] Msg ${msg_id} exceeded max retries (${read_ct}); marking failed`,
        );
        await markLogFailed(
          job.emailLogId,
          `Exceeded max retries: ${errMsg}`,
          supabase,
          msg_id,
        );
        await deleteQueueMessage(supabase, msg_id);
      }
      // Otherwise leave in queue — transient network error, retry on next run without touching the log
      failed++;
      continue;
    } finally {
      clearTimeout(timeout);
    }

    if (!res.ok) {
      const body = await res.text();
      const errMsg = `Resend ${res.status}: ${body}`;
      console.error(`[email-drain] Send failed for msg ${msg_id}: ${errMsg}`);

      // 429 = rate-limited (transient); 4xx = permanent; 5xx = transient
      const isPermanent = res.status >= 400 && res.status < 500 &&
        res.status !== 429;
      const isTransientExhausted = !isPermanent &&
        read_ct >= MAX_QUEUE_READ_COUNT;

      if (isPermanent || isTransientExhausted) {
        if (isTransientExhausted) {
          console.error(
            `[email-drain] Msg ${msg_id} exceeded max retries (${read_ct}); marking failed`,
          );
        }
        await markLogFailed(job.emailLogId, errMsg, supabase, msg_id);
        await deleteQueueMessage(supabase, msg_id);
      }
      // For transient failures below the retry limit, leave the queue message and don't touch the log
      // so the drain retries naturally without confusing the auto-retry cron.
      failed++;
      continue;
    }

    console.log(
      `[email-drain] Sent msg ${msg_id}: ${job.emailType} → ${
        redactEmail(job.to)
      }`,
    );

    // Resend's id is the only key its delivery webhooks send back, so record it
    // here or the row can never be resolved from an event. A malformed body is
    // not worth failing an already-accepted send over — log without the id.
    let providerMessageId: string | null = null;
    try {
      const body = await res.json();
      providerMessageId = typeof body?.id === "string" ? body.id : null;
      if (!providerMessageId) {
        console.warn(
          `[email-drain] Resend response for msg ${msg_id} had no id; delivery events will not resolve`,
        );
      }
    } catch (parseErr) {
      console.warn(
        `[email-drain] Could not parse Resend response for msg ${msg_id}:`,
        parseErr,
      );
    }

    if (job.emailLogId) {
      try {
        const { error: updateError } = await supabase
          .from("email_logs")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
            error: null,
            // Only write the id when we actually have one. A queue message can be
            // redelivered (e.g. deleteQueueMessage failed after a successful send),
            // and writing null on that second pass would erase the id stored the
            // first time — orphaning every delivery event for this email.
            ...(providerMessageId ? { provider_message_id: providerMessageId } : {}),
          })
          .eq("id", job.emailLogId);
        if (updateError) {
          console.error(
            `[email-drain] Failed to update email_log for msg ${msg_id}:`,
            updateError,
          );
        }
      } catch (dbErr) {
        console.error(
          `[email-drain] Failed to update email_log for msg ${msg_id}:`,
          dbErr,
        );
      }
    }

    if (await deleteQueueMessage(supabase, msg_id)) {
      sent++;
    } else {
      failed++;
    }
  }

  return new Response(JSON.stringify({ sent, failed }), {
    headers: { "Content-Type": "application/json" },
  });
});
