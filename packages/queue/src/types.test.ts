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
  });

  it("rejects an unknown discriminant on the top-level union", () => {
    expect(queuePayloadSchema.safeParse({ type: "nope", retryCount: 0 }).success).toBe(false);
  });
});

describe("canonical event identity on queue payloads (playa-0i3qp.11.4.1)", () => {
  const ORG = "11111111-1111-4111-8111-111111111111";
  const EVENT = "33333333-3333-4333-8333-333333333333";
  const USER = "44444444-4444-4444-8444-444444444444";

  const push = { type: "push", orgId: ORG, userIds: [USER], title: "T", body: "B", category: "c", retryCount: 0 };
  const adminNotification = {
    type: "admin_notification",
    memberName: "M",
    memberId: USER,
    changeType: "Arrival",
    changeDetails: [],
    orgId: ORG,
    retryCount: 0,
  };
  const photoExport = { type: "photo_export", jobId: USER, orgId: ORG, retryCount: 0 };

  it.each([
    ["push", push],
    ["admin_notification", adminNotification],
    ["photo_export", photoExport],
  ] as const)("%s accepts an optional canonical eventId", (queue, payload) => {
    const schema = QUEUE_PAYLOAD_SCHEMAS[queue];
    expect(schema.safeParse(payload).success).toBe(true);
    expect(schema.parse({ ...payload, eventId: EVENT })).toMatchObject({ eventId: EVENT });
    expect(schema.safeParse({ ...payload, eventId: "2026" }).success).toBe(false);
  });

  it("rejects an event-scoped push that targets an org-wide role", () => {
    const { userIds: _userIds, ...roleOnly } = push;
    expect(QUEUE_PAYLOAD_SCHEMAS.push.safeParse({ ...roleOnly, role: "member", eventId: EVENT }).success).toBe(false);
    expect(QUEUE_PAYLOAD_SCHEMAS.push.safeParse({ ...push, role: "member", eventId: EVENT }).success).toBe(false);
  });

  it("names the outbound webhook idempotency key deliveryKey, not eventId", () => {
    const outbound = {
      type: "outbound_webhook",
      deliveryId: "d-1",
      endpointId: "ep-1",
      orgId: ORG,
      eventType: "application.status_changed",
      deliveryKey: "appl_1_approved",
      body: "{}",
      retryCount: 0,
    };
    expect(QUEUE_PAYLOAD_SCHEMAS.outbound_webhook.safeParse(outbound).success).toBe(true);
    const { deliveryKey, ...legacy } = outbound;
    expect(QUEUE_PAYLOAD_SCHEMAS.outbound_webhook.safeParse({ ...legacy, eventId: deliveryKey }).success).toBe(false);
  });
});
