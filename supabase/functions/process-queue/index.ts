import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { processAdminNotifMessage } from "./consumers/admin-notif.ts";
import { processDocumentSigningMessage } from "./consumers/document-signing.ts";
import { processEmailMessage } from "./consumers/email.ts";
import { processGivebutterOrphanCleanupMessage } from "./consumers/givebutter-orphan-cleanup.ts";
import { processGivebutterRefundMessage } from "./consumers/givebutter-refund.ts";
import { processGivebutterReplayMessage } from "./consumers/givebutter-replay.ts";
import { processOutboundWebhookMessage } from "./consumers/outbound-webhook.ts";
import { processWebhookFxMessage } from "./consumers/webhook-fx.ts";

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
};

interface PgmqMessage {
  msg_id: number;
  read_ct: number;
  enqueued_at: string;
  vt: string;
  message: Record<string, unknown>;
}

Deno.serve(async (req) => {
  try {
    const { queue } = await req.json();

    // Verify caller is authorized (pg_cron sends service_role key)
    const authHeader = req.headers.get("Authorization");
    const expectedKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!authHeader || !expectedKey || authHeader !== `Bearer ${expectedKey}`) {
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

    // Read batch of 10 messages with 30s visibility timeout
    const { data: messages, error: readError } = await supabase.rpc("pgmq_read", {
      queue_name: QUEUE_MAP[queue],
      vt: 30,
      qty: 10,
    });

    if (readError) {
      console.error("pgmq_read error:", readError);
      return new Response(JSON.stringify({ error: readError.message }), { status: 500 });
    }

    if (!messages || messages.length === 0) {
      return new Response(JSON.stringify({ processed: 0, failed: 0 }));
    }

    let processed = 0;
    let failed = 0;

    for (const msg of messages as PgmqMessage[]) {
      try {
        switch (queue) {
          case "email":
            await processEmailMessage(msg.message, supabase);
            break;
          case "push":
            // PLA-532: OneSignal removed and the push consumer deleted. Ack-drain any
            // in-flight queue messages without error instead of dead-lettering them.
            break;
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
          case "givebutter_orphan_cleanup":
            await processGivebutterOrphanCleanupMessage(msg.message);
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
        console.error(`Failed to process msg ${msg.msg_id}:`, err);
        failed++;

        // Use pgmq's built-in read count (incremented each time the message is delivered)
        const readCount = msg.read_ct ?? 0;
        const maxRetries = MAX_RETRIES[queue];

        if (readCount >= maxRetries) {
          const dlqPayload = {
            ...msg.message,
            retryCount: readCount,
            error: err instanceof Error ? err.message : "Unknown error",
            failedAt: new Date().toISOString(),
          };
          const { error: dlqError } = await supabase.rpc("pgmq_send", {
            queue_name: DLQ_MAP[queue],
            message: dlqPayload,
          });
          if (dlqError) {
            console.error(`Failed to send msg ${msg.msg_id} to DLQ:`, dlqError);
            // Leave message in source queue for retry
          } else {
            const { error: deleteError } = await supabase.rpc("pgmq_delete", {
              queue_name: QUEUE_MAP[queue],
              msg_id: msg.msg_id,
            });
            if (deleteError) {
              console.error(`Failed to delete msg ${msg.msg_id} after DLQ send:`, deleteError);
            }
            console.warn(`Moved msg ${msg.msg_id} to DLQ after ${readCount} reads`);
          }
        }
        // Otherwise: visibility timeout expires, message retries naturally
      }
    }

    return new Response(JSON.stringify({ processed, failed }));
  } catch (err) {
    console.error("Consumer error:", err);
    return new Response(JSON.stringify({ error: "Internal error" }), { status: 500 });
  }
});
