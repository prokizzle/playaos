import "server-only";

import { createClient } from "@supabase/supabase-js";

import type { QueueName, QueuePayload } from "./types";
import { pgmqName, QUEUE_PAYLOAD_SCHEMAS } from "./types";

/**
 * Service-role Supabase client for enqueueing. Self-contained (no portal-infra
 * dependency) so the queue package stays platform-level — usable from the
 * portal, the public/gift-layer API, and workers alike. `server-only` (above)
 * keeps the service-role key out of any client bundle. Accepts `SUPABASE_URL`
 * as a fallback to `NEXT_PUBLIC_SUPABASE_URL` for server-only environments
 * (workers, the public API) where the public var may be unset.
 */
function createServiceClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("One of NEXT_PUBLIC_SUPABASE_URL or SUPABASE_URL, and SUPABASE_SERVICE_ROLE_KEY, must be set");
  }

  return createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
}

/**
 * Enqueue a message to a pgmq queue via Supabase RPC.
 *
 * The RPC function `pgmq_send` is a thin SQL wrapper around `pgmq.send()`.
 * Returns the pgmq message ID on success.
 */
export async function enqueue(queueName: QueueName, payload: QueuePayload): Promise<{ msgId: number }> {
  if (queueName === "email" && process.env.PLAYAOS_DEMO_MODE === "1") {
    throw new Error("Email queueing is disabled in demo mode");
  }
  // Validate against the target queue's schema BEFORE enqueueing. The `type`
  // discriminant is 1:1 with the queue name, so this also rejects a payload
  // routed to the wrong queue. Failing here surfaces the bug at the call site
  // rather than as a silent, hard-to-trace failure in the async worker.
  const parsed = QUEUE_PAYLOAD_SCHEMAS[queueName].safeParse(payload);
  if (!parsed.success) {
    throw new Error(`Invalid ${queueName} queue payload: ${parsed.error.message}`);
  }

  const supabase = createServiceClient();

  const { data, error } = await supabase.rpc("pgmq_send", {
    queue_name: pgmqName(queueName),
    message: payload,
  });

  if (error) {
    throw new Error(`Failed to enqueue to ${queueName}: ${error.message}`);
  }

  return { msgId: data as number };
}
