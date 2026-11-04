/** Logical queue name → pgmq queue served by this worker. No Deno imports, so tests can import it. */
export const QUEUE_MAP = {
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
  photo_export: "playaos_photo_export_queue",
  broadcast_preparation: "playaos_broadcast_preparation_queue",
} as const;

export type QueueName = keyof typeof QUEUE_MAP;

/** True only for a queue this worker serves; own keys only, so `toString` or `__proto__` never match. */
export function isQueueName(value: unknown): value is QueueName {
  return typeof value === "string" && Object.hasOwn(QUEUE_MAP, value);
}
