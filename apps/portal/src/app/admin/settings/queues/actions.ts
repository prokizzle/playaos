"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { ForbiddenError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { createServerSupabaseClient } from "@playa-os/portal-infra/supabase/server";
import { pgmqDlqName, pgmqName, QUEUE_NAMES } from "@playa-os/queue";

export interface QueueMetric {
  name: string;
  displayName: string;
  queueLength: number;
  dlqLength: number;
  oldestMsgAgeSec: number | null;
  totalMessages: number;
}

export async function getQueueMetrics(): Promise<{ success: boolean; data?: QueueMetric[]; error?: string }> {
  const result = await withErrorHandling(
    async (): Promise<QueueMetric[]> => {
      const { role } = await requireAdminContext();
      if (role !== "super_admin") {
        throw new ForbiddenError("Unauthorized: super_admin required");
      }

      const supabase = createServerSupabaseClient();

      const metrics = await Promise.all(
        QUEUE_NAMES.map(async (name) => {
          const [{ data: mainMetrics, error: mainError }, { data: dlqMetrics, error: dlqError }] = await Promise.all([
            supabase.rpc("pgmq_metrics", { queue_name: pgmqName(name) }),
            supabase.rpc("pgmq_metrics", { queue_name: pgmqDlqName(name) }),
          ]);

          if (mainError) throw new Error(`pgmq_metrics failed for ${name}: ${mainError.message}`);
          if (dlqError) throw new Error(`pgmq_metrics failed for ${name} DLQ: ${dlqError.message}`);

          const main = Array.isArray(mainMetrics) ? mainMetrics[0] : mainMetrics;
          const dlq = Array.isArray(dlqMetrics) ? dlqMetrics[0] : dlqMetrics;

          return {
            name,
            displayName: name.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
            queueLength: (main as { queue_length?: number } | null)?.queue_length ?? 0,
            dlqLength: (dlq as { queue_length?: number } | null)?.queue_length ?? 0,
            oldestMsgAgeSec: (main as { oldest_msg_age_sec?: number } | null)?.oldest_msg_age_sec ?? null,
            totalMessages: (main as { total_messages?: number } | null)?.total_messages ?? 0,
          };
        }),
      );

      return metrics;
    },
    { action: "getQueueMetrics" },
  );

  return {
    success: result.success,
    data: result.success ? result.data : undefined,
    error: result.success ? undefined : result.error,
  };
}

export async function retryDlqMessage(queueName: string, msgId: number): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { role } = await requireAdminContext();
      if (role !== "super_admin") {
        throw new ForbiddenError("Unauthorized: super_admin required");
      }

      const supabase = createServerSupabaseClient();
      const queue = QUEUE_NAMES.find((n) => n === queueName);
      if (!queue) throw new Error(`Unknown queue: ${queueName}`);

      // Page through DLQ to find the target message
      let msg: { msg_id: number; message: Record<string, unknown> } | undefined;
      while (!msg) {
        const { data: messages, error: readError } = await supabase.rpc("pgmq_read", {
          queue_name: pgmqDlqName(queue),
          vt: 5,
          qty: 100,
        });

        if (readError) throw new Error(`Failed to read DLQ: ${readError.message}`);

        const batch = (messages as { msg_id: number; message: Record<string, unknown> }[] | null) ?? [];
        if (batch.length === 0) break;

        msg = batch.find((m) => m.msg_id === msgId);
      }

      if (!msg) throw new Error("Message not found in DLQ");

      // Re-enqueue to main queue with reset retry count
      const payload = { ...msg.message, retryCount: 0 };
      const { error: sendError } = await supabase.rpc("pgmq_send", {
        queue_name: pgmqName(queue),
        message: payload,
      });
      if (sendError) throw new Error(`pgmq_send failed: ${sendError.message}`);

      // Delete from DLQ
      const { error: deleteError } = await supabase.rpc("pgmq_delete", {
        queue_name: pgmqDlqName(queue),
        msg_id: msgId,
      });
      if (deleteError) throw new Error(`pgmq_delete failed: ${deleteError.message}`);
    },
    { action: "retryDlqMessage" },
  );

  return { success: result.success, error: result.success ? undefined : result.error };
}
