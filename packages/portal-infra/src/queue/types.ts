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

// ---------------------------------------------------------------------------
// Payload types — one per queue
// ---------------------------------------------------------------------------

export interface EmailQueuePayload {
  type: "email";
  to: string;
  subject: string;
  emailType: string;
  html: string;
  from: string;
  memberId?: string;
  orgId: string;
  replyTo?: string;
  broadcastId?: string;
  retryCount: number;
}

export interface PushQueuePayload {
  type: "push";
  userIds?: string[];
  role?: string;
  segments?: string[];
  title: string;
  body: string;
  category: string;
  data?: Record<string, string>;
  retryCount: number;
}

export interface WebhookSideEffectsPayload {
  type: "webhook_side_effects";
  recipientId: string;
  recipientEmail: string;
  recipientName: string;
  payerAmount: number;
  paymentMethod: string;
  isDonationOnly: boolean;
  hasPaidDues: boolean;
  portalUrl: string;
  orgId: string;
  retryCount: number;
}

export interface AdminNotificationPayload {
  type: "admin_notification";
  memberName: string;
  memberId: string;
  changeType: string;
  changeDetails: string[];
  orgId: string;
  retryCount: number;
}

export interface AnalyticsPayload {
  type: "analytics";
  action: "identify" | "track";
  userId: string;
  data?: Record<string, unknown>;
  event?: string;
  retryCount: number;
}

export interface OutboundWebhookQueuePayload {
  type: "outbound_webhook";
  /** outbound_webhook_deliveries.id — the pending delivery row to fulfill */
  deliveryId: string;
  /** outbound_webhook_endpoints.id — the destination */
  endpointId: string;
  orgId: string;
  /** dotted event type, e.g. "application.status_changed" */
  eventType: string;
  /** stable idempotency key for this (endpoint, event) delivery */
  eventId: string;
  /** serialized event JSON body that is HMAC-signed and POSTed verbatim */
  body: string;
  retryCount: number;
}

export interface GivebutterRefundPayload {
  type: "givebutter_refund";
  transactionId: string;
  orgId: string;
  retryCount: number;
}

export interface GivebutterReplayPayload {
  type: "givebutter_replay";
  webhookLogId: string;
  orgId: string;
  retryCount: number;
}

export interface GivebutterOrphanCleanupPayload {
  type: "givebutter_orphan_cleanup";
  transactionId: string;
  orgId: string;
  retryCount: number;
}

export type QueuePayload =
  | EmailQueuePayload
  | PushQueuePayload
  | WebhookSideEffectsPayload
  | AdminNotificationPayload
  | AnalyticsPayload
  | OutboundWebhookQueuePayload
  | GivebutterRefundPayload
  | GivebutterReplayPayload
  | GivebutterOrphanCleanupPayload;
