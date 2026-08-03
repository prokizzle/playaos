import { AwsClient } from "https://esm.sh/aws4fetch@1";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { parseSqsBody } from "./parse.ts";
import { isFromAccount, mapEvent } from "./map.ts";

const DRAIN_BUDGET_MS = 50_000; // stop draining before the edge-fn wall-clock limit

interface SqsMessage {
  MessageId: string;
  ReceiptHandle: string;
  Body: string;
}

async function sqsCall(aws: AwsClient, region: string, target: string, payload: unknown): Promise<Response> {
  return aws.fetch(`https://sqs.${region}.amazonaws.com/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.0",
      "X-Amz-Target": `AmazonSQS.${target}`,
    },
    body: JSON.stringify(payload),
  });
}

Deno.serve(async (req) => {
  try {
    // Same auth gate as process-queue (ADR-069): pg_cron sends the shared
    // QUEUE_WORKER_KEY from Vault. Comparing against the reserved
    // SUPABASE_SERVICE_ROLE_KEY is what 401'd every cron call — its
    // platform-managed value on a new-API-keys project is not the legacy JWT.
    // `||` so an empty-string secret falls through to the local-serve fallback.
    const authHeader = req.headers.get("Authorization");
    const apiKey = req.headers.get("apikey");
    const expectedKey = Deno.env.get("QUEUE_WORKER_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const authorized =
      Boolean(expectedKey) && (apiKey === expectedKey || authHeader === `Bearer ${expectedKey}`);
    if (!authorized) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
    }

    const queueUrl = Deno.env.get("SES_EVENTS_SQS_URL");
    if (!queueUrl) return new Response(JSON.stringify({ processed: 0, note: "SES_EVENTS_SQS_URL unset" }));

    const region = Deno.env.get("AWS_REGION") ?? "us-east-1";
    const accessKeyId = Deno.env.get("AWS_ACCESS_KEY_ID_SES");
    const secretAccessKey = Deno.env.get("AWS_SECRET_ACCESS_KEY_SES");
    if (!accessKeyId || !secretAccessKey) {
      return new Response(JSON.stringify({ error: "Missing AWS SES creds" }), { status: 500 });
    }
    const expectedAccount = Deno.env.get("AWS_SES_ACCOUNT_ID") ?? "";
    if (!expectedAccount) {
      // Pipeline is live (SES_EVENTS_SQS_URL set) but the origin check is disabled — events
      // are trusted purely on the SQS/IAM queue policy. Surface it so a prod misconfig is visible.
      console.warn("[process-ses-events] AWS_SES_ACCOUNT_ID unset — SES origin check disabled");
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!supabaseUrl) return new Response(JSON.stringify({ error: "Missing SUPABASE_URL" }), { status: 500 });
    // DB access uses the platform-injected key, NOT the inbound-auth shared
    // secret: once QUEUE_WORKER_KEY rotates to an opaque value, PostgREST
    // would reject it and every RPC here would fail.
    const dbKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!dbKey) return new Response(JSON.stringify({ error: "Missing SUPABASE_SERVICE_ROLE_KEY" }), { status: 500 });
    const supabase = createClient(supabaseUrl, dbKey);

    const aws = new AwsClient({ accessKeyId, secretAccessKey, region, service: "sqs" });

    let processed = 0;
    let skipped = 0;
    let retried = 0;

    const startedAt = Date.now();
    while (true) {
      const remainingMs = DRAIN_BUDGET_MS - (Date.now() - startedAt);
      if (remainingMs <= 0) break;
      // Long polling (empty response ⇒ queue truly drained), but cap the wait to the remaining
      // budget so total wall-clock stays within DRAIN_BUDGET_MS (+ one in-flight request).
      const waitSeconds = Math.min(20, Math.max(1, Math.floor(remainingMs / 1000)));
      const recvRes = await sqsCall(aws, region, "ReceiveMessage", {
        QueueUrl: queueUrl,
        MaxNumberOfMessages: 10,
        WaitTimeSeconds: waitSeconds,
      });
      if (!recvRes.ok) {
        console.error("SQS ReceiveMessage failed:", recvRes.status, await recvRes.text());
        break;
      }
      const { Messages } = (await recvRes.json()) as { Messages?: SqsMessage[] };
      if (!Messages || Messages.length === 0) break; // queue drained

      for (const msg of Messages) {
        const event = parseSqsBody(msg.Body);
        let ack = true;

        if (!event) {
          console.error("Unparseable SES event, acking:", msg.MessageId);
        } else if (!isFromAccount(event, expectedAccount)) {
          // Do NOT delete — leave for retry/DLQ so a wrong AWS_SES_ACCOUNT_ID surfaces as a
          // visible backlog rather than silently destroying every event.
          console.error("SES event from unexpected account, leaving for retry/DLQ:", event.mail.sendingAccountId);
          ack = false;
        } else {
          const m = mapEvent(event);
          if (m.status === null) {
            skipped++; // ignored event type → ack
          } else {
            const { data: matched, error } = await supabase.rpc("apply_ses_event", {
              p_message_id: event.mail.messageId,
              p_status: m.status,
              p_priority: m.priority,
              p_delivered_at: m.deliveredAt,
              p_bounced_at: m.bouncedAt,
              p_complained_at: m.complainedAt,
              p_bounce_type: m.bounceType,
              p_suppress: m.suppress,
              p_recipients: m.recipients,
            });
            if (error) {
              console.error("apply_ses_event failed, leaving for retry:", error);
              ack = false;
            } else if (matched === true) {
              processed++;
            } else {
              // false (send not logged yet) OR an unexpected null — not confirmed applied, so
              // leave for retry (visibility timeout), DLQ after maxReceiveCount. Never treat a
              // non-true result as success.
              ack = false;
              retried++;
            }
          }
        }

        if (ack) {
          const delRes = await sqsCall(aws, region, "DeleteMessage", {
            QueueUrl: queueUrl,
            ReceiptHandle: msg.ReceiptHandle,
          });
          if (!delRes.ok) console.error("SQS DeleteMessage failed:", msg.MessageId, await delRes.text());
        }
      }
    }

    return new Response(JSON.stringify({ processed, skipped, retried }));
  } catch (err) {
    console.error("process-ses-events error:", err);
    return new Response(JSON.stringify({ error: "Internal error" }), { status: 500 });
  }
});
