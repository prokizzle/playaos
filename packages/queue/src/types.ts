import { z } from "zod";

export const QUEUE_NAMES = [
  "email",
  "push",
  "webhook_side_effects",
  "admin_notification",
  "analytics",
  "outbound_webhook",
  "givebutter_refund",
  "givebutter_replay",
  "givebutter_orphan_cleanup",
  "givebutter_discount_cleanup",
  "photo_export",
  "broadcast_preparation",
] as const;

export type QueueName = (typeof QUEUE_NAMES)[number];

/** pgmq queue name (prefixed for namespacing) */
export function pgmqName(queue: QueueName): string {
  return `playaos_${queue}_queue`;
}

/** pgmq dead letter queue name */
export function pgmqDlqName(queue: QueueName): string {
  return `playaos_${queue}_dlq`;
}

/**
 * Canonical event (`events.id`) a message belongs to (playa-0i3qp.11.4.1). Optional so
 * in-flight legacy messages stay valid; consumers treat its absence as org-wide and never
 * infer an event from a year or the current date.
 */
const canonicalEventId = z.string().uuid().optional();

// ---------------------------------------------------------------------------
// Payload schemas — one per queue (PLA-330). Zod is the single source of truth:
// the exported interfaces are `z.infer`red from these, and `enqueue()` validates
// against the target queue's schema so a malformed or misrouted message fails
// fast at the call site instead of silently in the async worker.
// ---------------------------------------------------------------------------

export const emailQueuePayloadSchema = z.object({
  type: z.literal("email"),
  to: z.string(),
  subject: z.string(),
  emailType: z.string(),
  html: z.string(),
  from: z.string(),
  memberId: z.string().optional(),
  orgId: z.string(),
  replyTo: z.string().optional(),
  broadcastId: z.string().optional(),
  idempotencyKey: z.string().optional(),
  sendBefore: z.string().datetime().optional(),
  retryCount: z.number(),
});

export const pushQueuePayloadSchema = z
  .object({
    type: z.literal("push"),
    orgId: z.string().uuid(),
    userIds: z.array(z.string().uuid()).optional(),
    role: z.string().min(1).optional(),
    title: z.string(),
    body: z.string(),
    category: z.string(),
    data: z.record(z.string(), z.string()).optional(),
    eventId: canonicalEventId,
    retryCount: z.number(),
  })
  .refine((p) => (p.userIds !== undefined && p.userIds.length > 0) || p.role !== undefined, {
    message: "Push payload requires role or a non-empty userIds array",
  })
  // Roles are org-wide: an event audience must be resolved to userIds by the producer, and a role
  // alongside it would widen the push to the whole org while still being logged as event-scoped.
  .refine((p) => p.eventId === undefined || (p.role === undefined && p.userIds !== undefined && p.userIds.length > 0), {
    message: "Event-scoped push payload requires userIds and no role; role targeting is org-wide",
  });

export const webhookSideEffectsPayloadSchema = z.object({
  type: z.literal("webhook_side_effects"),
  recipientId: z.string(),
  recipientEmail: z.string(),
  recipientName: z.string(),
  payerAmount: z.number(),
  paymentMethod: z.string(),
  isDonationOnly: z.boolean(),
  hasPaidDues: z.boolean(),
  portalUrl: z.string(),
  orgId: z.string(),
  retryCount: z.number(),
});

export const adminNotificationPayloadSchema = z.object({
  type: z.literal("admin_notification"),
  memberName: z.string(),
  memberId: z.string(),
  changeType: z.string(),
  changeDetails: z.array(z.string()),
  orgId: z.string(),
  eventId: canonicalEventId,
  retryCount: z.number(),
});

export const analyticsPayloadSchema = z.object({
  type: z.literal("analytics"),
  action: z.enum(["identify", "track"]),
  userId: z.string(),
  data: z.record(z.string(), z.unknown()).optional(),
  event: z.string().optional(),
  retryCount: z.number(),
});

export const outboundWebhookQueuePayloadSchema = z.object({
  type: z.literal("outbound_webhook"),
  /** outbound_webhook_deliveries.id — the pending delivery row to fulfill */
  deliveryId: z.string(),
  /** outbound_webhook_endpoints.id — the destination */
  endpointId: z.string(),
  orgId: z.string(),
  /** dotted event type, e.g. "application.status_changed" */
  eventType: z.string(),
  /**
   * Stable idempotency key for this (endpoint, webhook event) delivery. Not a canonical
   * event id: it was named `eventId` before canonical events existed. The consumer still
   * reads the legacy name for messages enqueued before the rename.
   */
  deliveryKey: z.string(),
  /** serialized event JSON body that is HMAC-signed and POSTed verbatim */
  body: z.string(),
  retryCount: z.number(),
});

export const givebutterRefundPayloadSchema = z.object({
  type: z.literal("givebutter_refund"),
  transactionId: z.string(),
  orgId: z.string(),
  retryCount: z.number(),
});

export const givebutterReplayPayloadSchema = z.object({
  type: z.literal("givebutter_replay"),
  webhookLogId: z.string(),
  orgId: z.string(),
  retryCount: z.number(),
});

export const givebutterDiscountCleanupPayloadSchema = z.object({
  type: z.literal("givebutter_discount_cleanup"),
  orgId: z.string().uuid(),
  campaignId: z.string().regex(/^\d+$/),
  discountCodeId: z.string().regex(/^\d+$/),
  /**
   * The event the code belonged to (playa-0i3qp.11.4.12), for logs only: the delete is keyed by
   * campaign and code id. Absent on an annual code and on payloads enqueued before this field.
   */
  eventId: z.string().uuid().optional(),
  retryCount: z.number().int().nonnegative(),
});

export const givebutterOrphanCleanupPayloadSchema = z.object({
  type: z.literal("givebutter_orphan_cleanup"),
  transactionId: z.string(),
  orgId: z.string(),
  retryCount: z.number(),
});

/** One admin member-photo ZIP export (PLA-1217). Consumer rebuilds the archive. */
export const photoExportPayloadSchema = z.object({
  type: z.literal("photo_export"),
  jobId: z.string().uuid(),
  orgId: z.string().uuid(),
  eventId: canonicalEventId,
  retryCount: z.number(),
});

/** A durable custom-audience broadcast. Credentials/content remain in their owned stores. */
export const broadcastPreparationPayloadSchema = z.object({
  type: z.literal("broadcast_preparation"),
  broadcastId: z.string().uuid(),
  orgId: z.string().uuid(),
  retryCount: z.number().int().nonnegative(),
});

// ---------------------------------------------------------------------------
// Payload types — inferred from the schemas above (no drift possible).
// ---------------------------------------------------------------------------

export type EmailQueuePayload = z.infer<typeof emailQueuePayloadSchema>;
export type PushQueuePayload = z.infer<typeof pushQueuePayloadSchema>;
export type WebhookSideEffectsPayload = z.infer<typeof webhookSideEffectsPayloadSchema>;
export type AdminNotificationPayload = z.infer<typeof adminNotificationPayloadSchema>;
export type AnalyticsPayload = z.infer<typeof analyticsPayloadSchema>;
export type OutboundWebhookQueuePayload = z.infer<typeof outboundWebhookQueuePayloadSchema>;
export type GivebutterRefundPayload = z.infer<typeof givebutterRefundPayloadSchema>;
export type GivebutterReplayPayload = z.infer<typeof givebutterReplayPayloadSchema>;
export type GivebutterOrphanCleanupPayload = z.infer<typeof givebutterOrphanCleanupPayloadSchema>;
export type PhotoExportPayload = z.infer<typeof photoExportPayloadSchema>;

/** Discriminated union over `type` — validates any known queue payload. */
export const queuePayloadSchema = z.discriminatedUnion("type", [
  emailQueuePayloadSchema,
  pushQueuePayloadSchema,
  webhookSideEffectsPayloadSchema,
  adminNotificationPayloadSchema,
  analyticsPayloadSchema,
  outboundWebhookQueuePayloadSchema,
  givebutterRefundPayloadSchema,
  givebutterReplayPayloadSchema,
  givebutterOrphanCleanupPayloadSchema,
  givebutterDiscountCleanupPayloadSchema,
  photoExportPayloadSchema,
  broadcastPreparationPayloadSchema,
]);

export type QueuePayload = z.infer<typeof queuePayloadSchema>;

/**
 * Per-queue payload schema. The `type` discriminant is 1:1 with the queue name,
 * so validating a payload against `QUEUE_PAYLOAD_SCHEMAS[queue]` also rejects a
 * payload routed to the wrong queue (e.g. a push payload sent to `email`).
 */
export const QUEUE_PAYLOAD_SCHEMAS: Record<QueueName, z.ZodType<QueuePayload>> = {
  email: emailQueuePayloadSchema,
  push: pushQueuePayloadSchema,
  webhook_side_effects: webhookSideEffectsPayloadSchema,
  admin_notification: adminNotificationPayloadSchema,
  analytics: analyticsPayloadSchema,
  outbound_webhook: outboundWebhookQueuePayloadSchema,
  givebutter_refund: givebutterRefundPayloadSchema,
  givebutter_replay: givebutterReplayPayloadSchema,
  givebutter_orphan_cleanup: givebutterOrphanCleanupPayloadSchema,
  givebutter_discount_cleanup: givebutterDiscountCleanupPayloadSchema,
  photo_export: photoExportPayloadSchema,
  broadcast_preparation: broadcastPreparationPayloadSchema,
};
