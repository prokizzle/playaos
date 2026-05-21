import { createServerSupabaseClient } from "@playa-os/portal-infra/supabase/server";

import type { QueueName, QueuePayload } from "./types";
import { pgmqName } from "./types";

/**
 * Enqueue a message to a pgmq queue via Supabase RPC.
 *
 * The RPC function `pgmq_send` is a thin SQL wrapper around `pgmq.send()`.
 * Returns the pgmq message ID on success.
 */
export async function enqueue(queueName: QueueName, payload: QueuePayload): Promise<{ msgId: number }> {
  const supabase = createServerSupabaseClient();

  const { data, error } = await supabase.rpc("pgmq_send", {
    queue_name: pgmqName(queueName),
    message: payload,
  });

  if (error) {
    throw new Error(`Failed to enqueue to ${queueName}: ${error.message}`);
  }

  return { msgId: data as number };
}
