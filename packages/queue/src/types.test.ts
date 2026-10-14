import { describe, expect, it } from "vitest";

import { pgmqDlqName, pgmqName, QUEUE_NAMES, QUEUE_PAYLOAD_SCHEMAS, queuePayloadSchema } from "./types";

describe("queue naming", () => {
  it("prefixes each queue name for pgmq", () => {
    for (const q of QUEUE_NAMES) {
      expect(pgmqName(q)).toBe(`playaos_${q}_queue`);
      expect(pgmqDlqName(q)).toBe(`playaos_${q}_dlq`);
    }
  });
});

describe("queue payload schemas", () => {
  it("validates both broadcast target identities and excludes content/credentials from dispatch", () => {
    const payload = {
      type: "broadcast_preparation",
      orgId: "11111111-1111-4111-8111-111111111111",
      broadcastId: "22222222-2222-4222-8222-222222222222",
      retryCount: 0,
    };
    expect(queuePayloadSchema.parse(payload)).toEqual(payload);
    expect(queuePayloadSchema.safeParse({ ...payload, orgId: "invalid" }).success).toBe(false);
    expect(queuePayloadSchema.safeParse({ ...payload, broadcastId: "invalid" }).success).toBe(false);
    expect(queuePayloadSchema.parse({ ...payload, apiKey: "secret", html: "private content" })).toEqual(payload);
  });
  it("has a schema for every queue name", () => {
    for (const q of QUEUE_NAMES) {
      expect(QUEUE_PAYLOAD_SCHEMAS[q]).toBeDefined();
    }
  });

  it("each queue's schema requires the matching discriminant type", () => {
    // The `type` literal is 1:1 with the queue name, so the per-queue schema
    // doubles as a queue/payload-mismatch guard.
    for (const q of QUEUE_NAMES) {
      const parsedType = QUEUE_PAYLOAD_SCHEMAS[q].safeParse({ type: q });
      // Either the type is accepted (and other fields flagged) or rejected, but a
      // WRONG type is always rejected.
      const wrongType = QUEUE_PAYLOAD_SCHEMAS[q].safeParse({ type: "definitely_not_a_queue" });
      expect(wrongType.success).toBe(false);
      // Sanity: a bare `{type}` is missing required fields for every queue, so it fails —
      // this asserts the schema actually validates fields, not just the discriminant.
      expect(parsedType.success).toBe(false);
    }
  });

  it("accepts a fully-formed payload for representative queues", () => {
    expect(
      queuePayloadSchema.safeParse({
        type: "email",
        to: "a@b.com",
        subject: "s",
        emailType: "transactional",
        html: "<p>h</p>",
        from: "n@b.com",
        orgId: "org-1",
        retryCount: 0,
      }).success,
    ).toBe(true);

    expect(
      QUEUE_PAYLOAD_SCHEMAS.givebutter_refund.safeParse({
        type: "givebutter_refund",
        transactionId: "tx-1",
        orgId: "org-1",
        retryCount: 0,
      }).success,
    ).toBe(true);

    expect(
      QUEUE_PAYLOAD_SCHEMAS.push.safeParse({
        type: "push",
        orgId: "11111111-1111-4111-8111-111111111111",
        title: "T",
        body: "B",
        category: "c",
        retryCount: 0,
      }).success,
    ).toBe(false);

    expect(
      QUEUE_PAYLOAD_SCHEMAS.push.safeParse({
        type: "push",
        orgId: "11111111-1111-4111-8111-111111111111",
        title: "T",
        body: "B",
        category: "c",
        role: "member",
        retryCount: 0,
      }).success,
    ).toBe(true);

    expect(
      QUEUE_PAYLOAD_SCHEMAS.push.safeParse({
        type: "push",
        title: "T",
        body: "B",
        category: "c",
        retryCount: 0,
      }).success,
    ).toBe(false);

    expect(
      QUEUE_PAYLOAD_SCHEMAS.bm_sync.safeParse({
        type: "bm_sync",
        resource: "camp",
        year: 2026,
        retryCount: 0,
      }).success,
    ).toBe(true);

    expect(
      QUEUE_PAYLOAD_SCHEMAS.bm_embed.safeParse({
        type: "bm_embed",
        resource: "event",
        year: 2026,
        retryCount: 0,
      }).success,
    ).toBe(true);
  });

  it("rejects an unknown discriminant on the top-level union", () => {
    expect(queuePayloadSchema.safeParse({ type: "nope", retryCount: 0 }).success).toBe(false);
  });
});
