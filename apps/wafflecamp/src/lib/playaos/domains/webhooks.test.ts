// @vitest-environment node
import type { PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { buildWebhooksDomain } from "./webhooks";

describe("admin webhook facade", () => {
  it("maps display-safe logs and queue state while keeping replay member-bound", async () => {
    const api = {
      page: vi.fn().mockResolvedValue({
        logs: [
          {
            id: "log",
            provider: "givebutter",
            eventType: "transaction.succeeded",
            processingStatus: "failed",
            errorMessage: "Unknown member",
            createdAt: "2026-10-08",
            processedAt: null,
            payload: { data: { email: "payer@test.invalid" } },
          },
        ],
        queueStatus: [
          {
            queueName: "gb_webhook_replay",
            queueDepth: 1,
            maxReadCount: 2,
            oldestEnqueuedAt: null,
            archivedCount: 0,
            latestArchivedAt: null,
          },
        ],
      }),
      retry: vi.fn().mockResolvedValue({ queued: true }),
      match: vi.fn().mockResolvedValue({ queued: true }),
      retryFailed: vi.fn().mockResolvedValue({ queued: 2, failed: 1 }),
      candidates: vi.fn().mockResolvedValue([]),
    };
    const domain = buildWebhooksDomain(() => ({ admin: { webhooks: api } }) as unknown as PlayaOSClient);
    const page = await domain.page();
    expect(page.logs[0]).toMatchObject({
      event_type: "transaction.succeeded",
      processing_status: "failed",
      payload: { data: { email: "payer@test.invalid" } },
    });
    expect(page.queueStatus[0]).toMatchObject({ queue_name: "gb_webhook_replay", depth: 1 });
    await domain.retry("log");
    await domain.match("log", { kind: "candidate", profileId: "member" });
    expect(api.retry).toHaveBeenCalledWith("log");
    expect(api.match).toHaveBeenCalledWith("log", { kind: "candidate", profileId: "member" });
    await expect(domain.retryFailed()).resolves.toEqual({ queued: 2, failed: 1 });
  });
});
