import { processGivebutterDiscountCleanupMessage } from "./consumers/givebutter-discount-cleanup.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { processAdminNotifMessage } from "./consumers/admin-notif.ts";
import { processBmEmbedMessage } from "./consumers/bm-embed.ts";
import { processBmSyncMessage } from "./consumers/bm-sync.ts";
import { processDocumentSigningMessage } from "./consumers/document-signing.ts";
import { processEmailMessage } from "./consumers/email.ts";
import { processGivebutterOrphanCleanupMessage } from "./consumers/givebutter-orphan-cleanup.ts";
import { processGivebutterRefundMessage } from "./consumers/givebutter-refund.ts";
import { processGivebutterReplayMessage } from "./consumers/givebutter-replay.ts";
import { processOutboundWebhookMessage } from "./consumers/outbound-webhook.ts";
import { processPhotoExportMessage } from "./consumers/photo-export.ts";
import { processPushMessage } from "./consumers/push.ts";
import { processWebhookFxMessage } from "./consumers/webhook-fx.ts";
import {
  DeferredError,
  MAX_DEFERRALS,
  deferralsExhausted,
  nextDeferralPayload,
  readDeferralCount,
} from "./deferral.ts";

const QUEUE_MAP: Record<string, string> = {
  email: "playaos_email_queue",
  push: "playaos_push_queue",
  webhook_side_effects: "playaos_webhook_side_effects_queue",
  admin_notification: "playaos_admin_notification_queue",
  document_signing: "playaos_document_signing_queue",
  outbound_webhook: "playaos_outbound_webhook_queue",
  givebutter_refund: "playaos_givebutter_refund_queue",
  givebutter_replay: "playaos_givebutter_replay_queue",
  givebutter_orphan_cleanup: "playaos_givebutter_orphan_cleanup_queue",
  givebutter_discount_cleanup: "playaos_givebutter_discount_cleanup_queue",
  bm_sync: "playaos_bm_sync_queue",
  bm_embed: "playaos_bm_embed_queue",
  photo_export: "playaos_photo_export_queue",
};

const DLQ_MAP: Record<string, string> = {
  email: "playaos_email_dlq",
  push: "playaos_push_dlq",
  webhook_side_effects: "playaos_webhook_side_effects_dlq",
  admin_notification: "playaos_admin_notification_dlq",
  document_signing: "playaos_document_signing_dlq",
  outbound_webhook: "playaos_outbound_webhook_dlq",
  givebutter_refund: "playaos_givebutter_refund_dlq",
  givebutter_replay: "playaos_givebutter_replay_dlq",
  givebutter_orphan_cleanup: "playaos_givebutter_orphan_cleanup_dlq",
  givebutter_discount_cleanup: "playaos_givebutter_discount_cleanup_dlq",
  bm_sync: "playaos_bm_sync_dlq",
  bm_embed: "playaos_bm_embed_dlq",
  photo_export: "playaos_photo_export_dlq",
};

const MAX_RETRIES: Record<string, number> = {
  email: 3,
  push: 3,
  webhook_side_effects: 5,
  admin_notification: 3,
  document_signing: 3,
  outbound_webhook: 5,
  givebutter_refund: 5,
  givebutter_replay: 5,
  givebutter_orphan_cleanup: 5,
  givebutter_discount_cleanup: 5,
  bm_sync: 3,
  bm_embed: 3,
  photo_export: 3,
};

/** Overrides only — default qty=10, vt=30. Keep in sync with packages/queue/src/config.ts. */
const BATCH_SIZE: Partial<Record<string, number>> = {
  // One push job per invoke: large role broadcasts can exceed a single lease.
  push: 1,
  // One resource-year per invoke: fetch + upsert of ~2k events can exceed 30s.
  // This does NOT order camp before art/event — `_invoke_queue_worker()` is
  // fire-and-forget and pg_cron can overlap invocations, so art/event may be
  // read while camp is still running. Ordering is enforced by the event
  // consumer's own camp+art precondition (DeferredError), not by batch size.
  bm_sync: 1,
  // One 64-row gateway request per invoke; continuations drain the remainder.
  bm_embed: 1,
  // One archive per invoke: building + uploading a ZIP can exceed 30s.
  photo_export: 1,
};

const VT_SECONDS: Partial<Record<string, number>> = {
  push: 120,
  bm_sync: 300,
  bm_embed: 120,
  photo_export: 300,
};

interface PgmqMessage {
  msg_id: number;
  read_ct: number;
  enqueued_at: string;
  vt: string;
  message: Record<string, unknown>;
}

// deno-lint-ignore no-explicit-any
type SupabaseLike = { rpc: (fn: string, args: Record<string, unknown>) => Promise<any> };

/**
 * Move a message to its DLQ and drop it from the source queue. Leaves the
 * message in place when the DLQ send fails, so it retries rather than vanishes.
 */
async function moveToDlq(
  supabase: SupabaseLike,
  queue: string,
  msg: PgmqMessage,
  reason: string,
  retryCount: number,
): Promise<void> {
  const { error: dlqError } = await supabase.rpc("pgmq_send", {
    queue_name: DLQ_MAP[queue],
    message: { ...msg.message, retryCount, error: reason, failedAt: new Date().toISOString() },
  });
  if (dlqError) {
    console.error(`Failed to send msg ${msg.msg_id} to DLQ:`, dlqError);
    // Leave message in source queue for retry
    return;
  }
  const { error: deleteError } = await supabase.rpc("pgmq_delete", {
    queue_name: QUEUE_MAP[queue],
    msg_id: msg.msg_id,
  });
  if (deleteError) {
    console.error(`Failed to delete msg ${msg.msg_id} after DLQ send:`, deleteError);
  }
  console.warn(`Moved msg ${msg.msg_id} to DLQ: ${reason}`);
}

/**
 * Re-enqueue a deferred message with its deferral counter advanced.
 *
 * Send BEFORE delete: a crash between the two duplicates the job (harmless — the
 * precondition re-runs and upserts are idempotent) rather than dropping it.
 * Returns false when the re-send failed, so the caller can fall back to the
 * ordinary retry path instead of silently losing the job.
 */
async function reEnqueueDeferred(
  supabase: SupabaseLike,
  queue: string,
  msg: PgmqMessage,
): Promise<boolean> {
  const { error: sendError } = await supabase.rpc("pgmq_send", {
    queue_name: QUEUE_MAP[queue],
    message: nextDeferralPayload(msg.message),
  });
  if (sendError) {
    console.error(`Failed to re-enqueue deferred msg ${msg.msg_id}:`, sendError);
    return false;
  }
  const { error: deleteError } = await supabase.rpc("pgmq_delete", {
    queue_name: QUEUE_MAP[queue],
    msg_id: msg.msg_id,
  });
  if (deleteError) {
    // The replacement is already queued; the original will redeliver and defer
    // again, which is a duplicate rather than a loss.
    console.error(`Failed to delete deferred msg ${msg.msg_id} after re-enqueue:`, deleteError);
  }
  return true;
}

Deno.serve(async (req) => {
  try {
    const { queue } = await req.json();

    // Verify caller is authorized. pg_cron sends the shared QUEUE_WORKER_KEY
    // from Vault (see _invoke_queue_worker) in the `apikey` header — the shape
    // Supabase documents for non-JWT credentials, which is what allows the
    // key to be an opaque secret with no legacy-JWT dependency (those retire
    // end of 2026). verify_jwt is off for this function (config.toml), so
    // this comparison is the entire auth gate: it must remain fail-closed.
    // We compare against a custom-named secret because the platform-injected
    // SUPABASE_SERVICE_ROLE_KEY is reserved (cannot be set or read back on
    // new-API-key projects), which is how a silent value drift 401'd every
    // cron call for four months (ADR-069). The Bearer form and the
    // SUPABASE_SERVICE_ROLE_KEY fallback keep one-deploy-cycle compatibility
    // and local `supabase functions serve` working.
    // `||` not `??`: an empty-string QUEUE_WORKER_KEY (misconfigured secret)
    // must fall through to the fallback, not disable it.
    const expectedKey = Deno.env.get("QUEUE_WORKER_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const apiKey = req.headers.get("apikey");
    const authHeader = req.headers.get("Authorization");
    const authorized =
      Boolean(expectedKey) && (apiKey === expectedKey || authHeader === `Bearer ${expectedKey}`);
    if (!authorized) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
    }

    if (!queue || !QUEUE_MAP[queue]) {
      return new Response(JSON.stringify({ error: `Unknown queue: ${queue}` }), { status: 400 });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY" }),
        { status: 500 },
      );
    }
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const { data: messages, error: readError } = await supabase.rpc("pgmq_read", {
      queue_name: QUEUE_MAP[queue],
      vt: VT_SECONDS[queue] ?? 30,
      qty: BATCH_SIZE[queue] ?? 10,
    });

    if (readError) {
      console.error("pgmq_read error:", readError);
      return new Response(JSON.stringify({ error: readError.message }), { status: 500 });
    }

    if (!messages || messages.length === 0) {
      return new Response(JSON.stringify({ processed: 0, failed: 0, deferred: 0 }));
    }

    let processed = 0;
    let failed = 0;
    let deferred = 0;

    for (const msg of messages as PgmqMessage[]) {
      try {
        switch (queue) {
          case "email":
            await processEmailMessage(msg.message, supabase);
            break;
          case "push": {
            if (typeof processPushMessage !== "function") {
              throw new Error("push consumer is not a function");
            }
            await processPushMessage(msg.message);
            break;
          }
          case "webhook_side_effects":
            await processWebhookFxMessage(msg.message);
            break;
          case "admin_notification":
            await processAdminNotifMessage(msg.message);
            break;
          case "document_signing":
            await processDocumentSigningMessage(msg.message);
            break;
          case "outbound_webhook":
            await processOutboundWebhookMessage(msg.message);
            break;
          case "givebutter_refund":
            await processGivebutterRefundMessage(msg.message);
            break;
          case "givebutter_replay":
            await processGivebutterReplayMessage(msg.message);
            break;
          case "givebutter_discount_cleanup":
            await processGivebutterDiscountCleanupMessage(msg.message);
            break;
          case "givebutter_orphan_cleanup":
            await processGivebutterOrphanCleanupMessage(msg.message);
            break;
          case "bm_sync":
            await processBmSyncMessage(msg.message);
            break;
          case "bm_embed":
            await processBmEmbedMessage(msg.message);
            break;
          case "photo_export":
            await processPhotoExportMessage(msg.message);
            break;
          default:
            throw new Error(`No consumer implemented for queue: ${queue}`);
        }

        // Success: delete from queue
        const { data: deleted, error: deleteError } = await supabase.rpc("pgmq_delete", {
          queue_name: QUEUE_MAP[queue],
          msg_id: msg.msg_id,
        });
        if (deleteError || deleted === false) {
          console.error(
            `Failed to delete msg ${msg.msg_id} after processing:`,
            deleteError ?? "delete returned false",
          );
        }
        processed++;
      } catch (err) {
        const reason = err instanceof Error ? err.message : "Unknown error";

        // A deferral is a wait, not a failure: the consumer's prerequisites
        // aren't met yet. Re-enqueue instead of letting the visibility timeout
        // spend a retry, which would dead-letter a job that is merely waiting.
        if (err instanceof DeferredError) {
          if (deferralsExhausted(msg.message)) {
            console.warn(`Msg ${msg.msg_id} exhausted ${MAX_DEFERRALS} deferrals`);
            await moveToDlq(
              supabase,
              queue,
              msg,
              `Deferred ${MAX_DEFERRALS} times without prerequisites being met: ${reason}`,
              msg.read_ct ?? 0,
            );
            failed++;
            continue;
          }
          if (await reEnqueueDeferred(supabase, queue, msg)) {
            console.log(
              `Deferred msg ${msg.msg_id} (${readDeferralCount(msg.message) + 1}/${MAX_DEFERRALS}): ${reason}`,
            );
            deferred++;
            continue;
          }
          // Re-enqueue failed — fall through to the ordinary retry path so the
          // message still redelivers via its visibility timeout.
        }

        console.error(`Failed to process msg ${msg.msg_id}:`, err);
        failed++;

        // Use pgmq's built-in read count (incremented each time the message is delivered)
        const readCount = msg.read_ct ?? 0;
        const maxRetries = MAX_RETRIES[queue];

        if (readCount >= maxRetries) {
          await moveToDlq(supabase, queue, msg, reason, readCount);
        }
        // Otherwise: visibility timeout expires, message retries naturally
      }
    }

    return new Response(JSON.stringify({ processed, failed, deferred }));
  } catch (err) {
    console.error("Consumer error:", err);
    return new Response(JSON.stringify({ error: "Internal error" }), { status: 500 });
  }
});
