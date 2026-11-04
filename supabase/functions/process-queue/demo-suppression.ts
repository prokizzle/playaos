import type { QueueName } from "./queues.ts";

/**
 * Demo deployments must not reach any external service, including work queued
 * before a demo reset (`PLAYAOS_DEMO_MODE`, packages/portal-data/src/demo-mode.ts).
 *
 * Every queue is classified here, so a new queue cannot ship without a decision.
 * - `external`: the consumer calls a provider or a customer endpoint (email,
 *   Expo push, outbound webhooks, Givebutter API). In demo mode the message is
 *   acknowledged without running the consumer.
 * - `internal`: the consumer only touches this project's database, storage, its
 *   own routes, or enqueues further work that is itself classified here. A
 *   consumer that mixes both is `internal` only when it gates its own external
 *   call on demo mode: `webhook_side_effects` skips the Resend email but still
 *   records the in-app payment notification.
 */
export const QUEUE_CLASSIFICATION = {
  email: "external",
  push: "external",
  webhook_side_effects: "internal",
  admin_notification: "internal",
  document_signing: "internal",
  outbound_webhook: "external",
  givebutter_refund: "internal",
  givebutter_replay: "internal",
  givebutter_orphan_cleanup: "internal",
  givebutter_discount_cleanup: "external",
  photo_export: "internal",
  broadcast_preparation: "internal",
} as const satisfies Record<QueueName, "external" | "internal">;

/** True when this queue's message must be acknowledged without running its consumer. */
export function suppressInDemo(queue: string, demoModeFlag: string | undefined): boolean {
  if (demoModeFlag !== "1") return false;
  // Unknown queues fail closed: suppress rather than risk an external call.
  return (QUEUE_CLASSIFICATION as Record<string, string>)[queue] !== "internal";
}
