import type { QueueName } from "./types";

interface QueueConfig {
  maxRetries: number;
  batchSize: number;
  visibilityTimeoutSeconds: number;
}

/**
 * Queue configuration. NOTE: Edge Functions (supabase/functions/process-queue/index.ts)
 * cannot import from src/lib and duplicate MAX_RETRIES, batchSize, and vt values.
 * Keep both in sync when changing these values.
 */
export const QUEUE_CONFIG: Record<QueueName, QueueConfig> = {
  email: { maxRetries: 3, batchSize: 10, visibilityTimeoutSeconds: 30 },
  push: { maxRetries: 3, batchSize: 1, visibilityTimeoutSeconds: 120 },
  webhook_side_effects: { maxRetries: 5, batchSize: 10, visibilityTimeoutSeconds: 30 },
  admin_notification: { maxRetries: 3, batchSize: 10, visibilityTimeoutSeconds: 30 },
  analytics: { maxRetries: 3, batchSize: 10, visibilityTimeoutSeconds: 30 },
  outbound_webhook: { maxRetries: 5, batchSize: 10, visibilityTimeoutSeconds: 30 },
  givebutter_refund: { maxRetries: 5, batchSize: 10, visibilityTimeoutSeconds: 30 },
  givebutter_replay: { maxRetries: 5, batchSize: 10, visibilityTimeoutSeconds: 30 },
  givebutter_discount_cleanup: { maxRetries: 5, batchSize: 10, visibilityTimeoutSeconds: 30 },
  givebutter_orphan_cleanup: { maxRetries: 5, batchSize: 10, visibilityTimeoutSeconds: 30 },
  // One resource-year per tick: fetch + upsert of ~2k events can exceed 30s.
  bm_sync: { maxRetries: 3, batchSize: 1, visibilityTimeoutSeconds: 300 },
  bm_embed: { maxRetries: 3, batchSize: 1, visibilityTimeoutSeconds: 120 },
  // One archive per invoke: building + uploading a ZIP can exceed the default lease,
  // and a second worker on the same job would only redo the work.
  broadcast_preparation: { maxRetries: 5, batchSize: 1, visibilityTimeoutSeconds: 120 },
  photo_export: { maxRetries: 3, batchSize: 1, visibilityTimeoutSeconds: 300 },
};

export function isQueueEnabled(queue: QueueName): boolean {
  const raw = process.env.QUEUE_ENABLED;
  if (!raw) return false;

  const trimmed = raw.trim();
  if (trimmed === "all") return true;

  const enabled = trimmed.split(",").map((s) => s.trim());
  return enabled.includes(queue);
}
