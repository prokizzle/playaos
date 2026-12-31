import { QUEUE_NAMES } from "@playa-os/queue";
import { describe, expect, it } from "vitest";

import { QUEUE_MAP } from "../../supabase/functions/process-queue/queues";

/**
 * Every queue the Node producer (`@playa-os/queue`) can enqueue to must have a consumer in the
 * process-queue Edge Function. A producer-only queue accepts messages that nothing ever reads:
 * `analytics` sat in the producer list with no consumer until this guard was added.
 *
 * The reverse is allowed: the worker may serve queues filled from SQL (pg_cron fills
 * `document_signing`), which the Node producer never names.
 */
describe("queue producer/consumer parity", () => {
  it("every producer queue has a process-queue consumer", () => {
    const consumed = new Set(Object.keys(QUEUE_MAP));
    const orphaned = QUEUE_NAMES.filter((name) => !consumed.has(name));

    expect(orphaned, "Add a consumer in supabase/functions/process-queue, or drop the queue name").toEqual([]);
  });
});
