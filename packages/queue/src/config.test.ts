import { afterEach, describe, expect, it } from "vitest";

import { isQueueEnabled, QUEUE_CONFIG } from "./config";

describe("isQueueEnabled", () => {
  afterEach(() => {
    delete process.env.QUEUE_ENABLED;
  });

  it("returns false when QUEUE_ENABLED is not set", () => {
    delete process.env.QUEUE_ENABLED;
    expect(isQueueEnabled("email")).toBe(false);
  });

  it("returns true when QUEUE_ENABLED is 'all'", () => {
    process.env.QUEUE_ENABLED = "all";
    expect(isQueueEnabled("email")).toBe(true);
    expect(isQueueEnabled("push")).toBe(true);
  });

  it("returns true only for listed queues", () => {
    process.env.QUEUE_ENABLED = "email,push";
    expect(isQueueEnabled("email")).toBe(true);
    expect(isQueueEnabled("push")).toBe(true);
    expect(isQueueEnabled("webhook_side_effects")).toBe(false);
  });

  it("trims whitespace in queue names", () => {
    process.env.QUEUE_ENABLED = " email , push ";
    expect(isQueueEnabled("email")).toBe(true);
    expect(isQueueEnabled("push")).toBe(true);
  });
});

describe("QUEUE_CONFIG", () => {
  it("has config for all 13 queues", () => {
    expect(Object.keys(QUEUE_CONFIG)).toHaveLength(13);
    expect(QUEUE_CONFIG.email.maxRetries).toBe(3);
    expect(QUEUE_CONFIG.webhook_side_effects.maxRetries).toBe(5);
    expect(QUEUE_CONFIG.outbound_webhook.maxRetries).toBe(5);
    expect(QUEUE_CONFIG.givebutter_refund.maxRetries).toBe(5);
    expect(QUEUE_CONFIG.givebutter_replay.maxRetries).toBe(5);
    expect(QUEUE_CONFIG.givebutter_orphan_cleanup.maxRetries).toBe(5);
    expect(QUEUE_CONFIG.givebutter_discount_cleanup.maxRetries).toBe(5);
    expect(QUEUE_CONFIG.bm_sync.maxRetries).toBe(3);
    expect(QUEUE_CONFIG.bm_sync.batchSize).toBe(1);
    expect(QUEUE_CONFIG.bm_sync.visibilityTimeoutSeconds).toBe(300);
    expect(QUEUE_CONFIG.bm_embed).toEqual({ maxRetries: 3, batchSize: 1, visibilityTimeoutSeconds: 120 });
    expect(QUEUE_CONFIG.photo_export).toEqual({ maxRetries: 3, batchSize: 1, visibilityTimeoutSeconds: 300 });
  });
});
