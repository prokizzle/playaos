import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const receiveApplicationReply = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-data/applications/receive-reply", () => ({ receiveApplicationReply }));

const verifyResendWebhook = vi.hoisted(() => vi.fn());
const emailLogFindFirst = vi.hoisted(() => vi.fn());
const webhookFindFirst = vi.hoisted(() => vi.fn());
const insertValues = vi.hoisted(() => vi.fn());
const updateWhere = vi.hoisted(() => vi.fn((..._args: unknown[]) => Promise.resolve()));
const setPayloads = vi.hoisted(() => [] as Array<Record<string, unknown>>);

vi.mock("@playa-os/portal-infra/webhooks/resend", () => ({
  verifyResendWebhook: (...args: unknown[]) => verifyResendWebhook(...args),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: () => ({ values: (...args: unknown[]) => insertValues(...args) }),
    update: () => ({
      set: (payload: Record<string, unknown>) => {
        setPayloads.push(payload);
        return { where: (...args: unknown[]) => updateWhere(...args) };
      },
    }),
    query: {
      emailLogs: { findFirst: (...args: unknown[]) => emailLogFindFirst(...args) },
      webhookLogs: { findFirst: (...args: unknown[]) => webhookFindFirst(...args) },
    },
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  emailLogs: {
    id: "email_logs.id",
    providerMessageId: "email_logs.provider_message_id",
    status: "email_logs.status",
    $inferInsert: {},
  },
  webhookLogs: { provider: "webhook_logs.provider", providerEventId: "webhook_logs.provider_event_id" },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logWarning: vi.fn() }));

import { POST } from "./route";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const LOG_ID = "22222222-2222-4222-8222-222222222222";

function makeRequest(body = "raw-body"): NextRequest {
  return new Request("https://camp.playaos.app/api/webhooks/resend", {
    method: "POST",
    headers: { "svix-id": "msg_1", "svix-timestamp": "1700000000", "svix-signature": "v1,sig" },
    body,
  }) as unknown as NextRequest;
}

beforeEach(() => {
  setPayloads.length = 0;
  vi.clearAllMocks();
  process.env.RESEND_WEBHOOK_SECRET = "whsec_test";
  process.env.RESEND_APPLICATION_REPLIES_ENABLED = "true";
  insertValues.mockResolvedValue(undefined);
  updateWhere.mockImplementation(() => Promise.resolve());
  emailLogFindFirst.mockResolvedValue({ id: LOG_ID, orgId: ORG_ID });
});

describe("resend webhook POST", () => {
  it("defaults verified receiving events off before any handler or database work", async () => {
    delete process.env.RESEND_APPLICATION_REPLIES_ENABLED;
    verifyResendWebhook.mockReturnValue({ type: "email.received", data: { email_id: "incoming" } });
    const response = await POST(makeRequest());
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(receiveApplicationReply).not.toHaveBeenCalled();
    expect(emailLogFindFirst).not.toHaveBeenCalled();
    expect(insertValues).not.toHaveBeenCalled();
  });
  it("dispatches only verified received events before outgoing-log lookup", async () => {
    const event = { type: "email.received", data: { email_id: "incoming" } };
    verifyResendWebhook.mockReturnValue(event);
    receiveApplicationReply.mockResolvedValue(Response.json({ received: true }));
    const request = new Request("https://camp.playaos.app/api/webhooks/resend", { method: "POST", body: "payload" });
    expect((await POST(request as NextRequest)).status).toBe(200);
    expect(receiveApplicationReply).toHaveBeenCalledWith(event, "camp.playaos.app");
    expect(emailLogFindFirst).not.toHaveBeenCalled();
  });
  it("500s when RESEND_WEBHOOK_SECRET is unset", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET;
    const res = await POST(makeRequest());
    expect(res.status).toBe(500);
    expect(verifyResendWebhook).not.toHaveBeenCalled();
  });

  it("401s on an invalid signature", async () => {
    verifyResendWebhook.mockReturnValue(null);
    const res = await POST(makeRequest());
    expect(res.status).toBe(401);
  });

  it("400s on a validly signed payload that doesn't match the expected shape", async () => {
    verifyResendWebhook.mockReturnValue({ nope: true });
    const res = await POST(makeRequest());
    expect(res.status).toBe(400);
  });

  it("404s (retryable) when no matching email_logs row is found yet, without writing", async () => {
    emailLogFindFirst.mockResolvedValue(undefined);
    verifyResendWebhook.mockReturnValue({ type: "email.delivered", data: { email_id: "re_unknown" } });
    const res = await POST(makeRequest());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ applied: false });
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("marks the log delivered on email.delivered", async () => {
    verifyResendWebhook.mockReturnValue({ type: "email.delivered", data: { email_id: "re_123" } });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "resend", providerEventId: "msg_1", orgId: ORG_ID }),
    );
    expect(setPayloads[0]).toMatchObject({ status: "delivered" });
  });

  it("marks the log bounced on email.bounced", async () => {
    verifyResendWebhook.mockReturnValue({
      type: "email.bounced",
      data: { email_id: "re_123", bounce: { type: "hard" } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(setPayloads[0]).toMatchObject({ status: "bounced", bounceType: "hard" });
  });

  it("marks the log complained on email.complained", async () => {
    verifyResendWebhook.mockReturnValue({ type: "email.complained", data: { email_id: "re_123" } });
    await POST(makeRequest());
    expect(setPayloads[0]).toMatchObject({ status: "complained" });
  });

  it("stamps openedAt on email.opened without touching status", async () => {
    verifyResendWebhook.mockReturnValue({ type: "email.opened", data: { email_id: "re_123" } });
    await POST(makeRequest());
    expect(setPayloads[0]).toHaveProperty("openedAt");
    expect(setPayloads[0]).not.toHaveProperty("status");
  });

  it("stamps clickedAt on email.clicked", async () => {
    verifyResendWebhook.mockReturnValue({ type: "email.clicked", data: { email_id: "re_123" } });
    await POST(makeRequest());
    expect(setPayloads[0]).toHaveProperty("clickedAt");
  });

  it("ACKs email.sent without applying any update (already set at send time)", async () => {
    verifyResendWebhook.mockReturnValue({ type: "email.sent", data: { email_id: "re_123" } });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ applied: false });
    // Only the webhook_logs idempotency-claim write happens, never an email_logs update.
    expect(setPayloads).toHaveLength(1);
    expect(setPayloads[0]).toMatchObject({ processingStatus: "processed" });
  });

  it("ACKs as duplicate when the event was already processed", async () => {
    insertValues.mockRejectedValueOnce({ code: "23505" });
    webhookFindFirst.mockResolvedValue({ processingStatus: "processed" });
    verifyResendWebhook.mockReturnValue({ type: "email.delivered", data: { email_id: "re_123" } });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ duplicate: true });
    expect(setPayloads).toHaveLength(0);
  });

  it("re-processes when a prior attempt is still pending (Resend retry of a transient failure)", async () => {
    insertValues.mockRejectedValueOnce({ code: "23505" });
    webhookFindFirst.mockResolvedValue({ processingStatus: "pending" });
    verifyResendWebhook.mockReturnValue({ type: "email.delivered", data: { email_id: "re_123" } });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(setPayloads.some((p) => p.status === "delivered")).toBe(true);
  });

  it("500s and marks the event 'failed' when the write throws (so Resend retries)", async () => {
    updateWhere
      .mockImplementationOnce(() => Promise.reject(new Error("db down")))
      .mockImplementation(() => Promise.resolve());
    verifyResendWebhook.mockReturnValue({ type: "email.delivered", data: { email_id: "re_123" } });
    const res = await POST(makeRequest());
    expect(res.status).toBe(500);
    expect(setPayloads.some((p) => p.processingStatus === "failed")).toBe(true);
  });
});
