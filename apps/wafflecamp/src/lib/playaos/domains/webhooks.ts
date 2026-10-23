import type { PlayaOSClient } from "@playaos/api-client";

import type { QueueStatusRow } from "@/app/(portal)/admin/webhooks/QueueStatusPanel";
import type { Json } from "@/types/database";

export function buildWebhooksDomain(getClient: () => PlayaOSClient) {
  return {
    async page() {
      const page = await getClient().admin.webhooks.page();
      return {
        logs: page.logs.map((log) => ({
          id: log.id,
          provider: log.provider,
          event_type: log.eventType,
          processing_status: log.processingStatus,
          error_message: log.errorMessage,
          created_at: log.createdAt,
          processed_at: log.processedAt,
          payload: log.payload as Json,
        })),
        queueStatus: page.queueStatus.map(
          (queue): QueueStatusRow => ({
            queue_name: queue.queueName,
            depth: queue.queueDepth,
            max_read_ct: queue.maxReadCount,
            oldest_enqueued_at: queue.oldestEnqueuedAt,
            archived_count: queue.archivedCount,
            latest_archived_at: queue.latestArchivedAt,
          }),
        ),
      };
    },
    async candidates(payer: { firstName: string | null; lastName: string | null; phone: string | null }) {
      return (await getClient().admin.webhooks.candidates(payer)).map((candidate) => ({
        ...candidate,
        name: candidate.name ?? "Unknown",
        email: candidate.email ?? "",
        status: candidate.status ?? "",
      }));
    },
    async retry(id: string) {
      await getClient().admin.webhooks.retry(id);
    },
    async match(id: string, selection: { kind: "candidate"; profileId: string } | { kind: "email"; email: string }) {
      await getClient().admin.webhooks.match(id, selection);
    },
    retryFailed: () => getClient().admin.webhooks.retryFailed(),
  };
}
export type WebhooksDomain = ReturnType<typeof buildWebhooksDomain>;
