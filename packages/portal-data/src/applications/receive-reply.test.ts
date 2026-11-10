import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mapping: vi.fn(),
  message: vi.fn(),
  org: vi.fn(),
  application: vi.fn(),
  interviewer: vi.fn(),
  receipt: vi.fn(),
  execute: vi.fn(),
  values: vi.fn(),
  fetch: vi.fn(),
  transaction: vi.fn(),
  sender: vi.fn(),
  eventWritable: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("../email/receiving/sender", () => ({ getConfiguredReplySender: mocks.sender }));
// Stands in for an archived event: any archived-event check on the inbound path would refuse.
vi.mock("../org/event-writable", () => ({ assertEventWritable: mocks.eventWritable }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logWarning: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { organizations: { findFirst: mocks.org } },
    transaction: mocks.transaction,
  },
}));

import { PgDialect } from "drizzle-orm/pg-core";

import { ReceivingError } from "../email/receiving/types";
import { receiveApplicationReply, receiveConfiguredApplicationReply } from "./receive-reply";

const appId = "22222222-2222-4222-8222-222222222222";
const emailId = "33333333-3333-4333-8333-333333333333";
const event = {
  type: "email.received",
  data: {
    email_id: emailId,
    from: "Applicant <applicant@example.com>",
    to: [`reply-${appId}@inbound.example.com`],
    subject: "Scheduling",
  },
};
const tx = {
  query: {
    migrationIdMap: { findFirst: mocks.mapping },
    applicationMessages: { findFirst: mocks.message },
    applications: { findFirst: mocks.application },
    profiles: { findFirst: mocks.interviewer },
    webhookLogs: { findFirst: mocks.receipt },
  },
  execute: mocks.execute,
  insert: () => ({ values: mocks.values }),
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("RESEND_APPLICATION_REPLIES_API_KEY", undefined);
  vi.stubGlobal("fetch", mocks.fetch);
  process.env.NEXT_PUBLIC_BASE_DOMAIN = "playaos.app";
  process.env.RESEND_INBOUND_DOMAIN = "inbound.example.com";
  process.env.RESEND_API_KEY = "test-key";
  mocks.org.mockResolvedValue({ id: "org-1" });
  mocks.application.mockResolvedValue({ id: appId, assignedInterviewerId: "interviewer-1" });
  mocks.interviewer.mockResolvedValue({ email: "interviewer@example.com" });
  mocks.receipt.mockResolvedValue(undefined);
  mocks.transaction.mockImplementation((fn) => fn(tx));
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ id: emailId, text: "Hello <script>" }) });
  mocks.sender.mockResolvedValue({
    provider: { name: "ses" },
    from: "Camp <camp@example.com>",
    fingerprint: "a".repeat(64),
  });
});
describe("inbound application replies", () => {
  it("preserves permanent adapter content errors after transaction rollback", async () => {
    const response = await receiveConfiguredApplicationReply(
      {
        provider: "ses",
        messageId: "oversized",
        from: event.data.from,
        recipients: event.data.to,
        subject: "Reply",
        loadBody: async () => {
          throw new ReceivingError("Received email is too large", 413);
        },
      },
      {
        orgId: "org-1",
        hostname: "camp.playaos.app",
        inboundDomain: "inbound.example.com",
        forwardingIntegrationId: appId,
      },
    );
    expect(response.status).toBe(413);
    expect(mocks.values).not.toHaveBeenCalled();
  });
  it.each(["ses", "resend"] as const)(
    "stores a configured %s reply through the same workflow without a legacy forwarding queue",
    async (provider) => {
      mocks.interviewer.mockResolvedValue({ id: appId, email: "interviewer@example.com" });
      const response = await receiveConfiguredApplicationReply(
        {
          provider,
          messageId: provider === "ses" ? "ses-message-1" : emailId,
          from: event.data.from,
          recipients: event.data.to,
          subject: "Scheduling",
          body: "Hello",
        },
        {
          orgId: "org-1",
          hostname: "camp.playaos.app",
          inboundDomain: "inbound.example.com",
          forwardingIntegrationId: appId,
        },
      );
      expect(response.status).toBe(200);
      expect(mocks.fetch).not.toHaveBeenCalled();
      expect(mocks.sender).not.toHaveBeenCalled();
      const statements = mocks.execute.mock.calls.map(([q]) => new PgDialect().sqlToQuery(q));
      expect(statements.some((q) => q.sql.includes("pgmq_send"))).toBe(false);
      expect(mocks.values).toHaveBeenLastCalledWith(
        expect.objectContaining({
          provider,
          eventType: "application.reply.received",
          payload: {
            replyDelivery: expect.objectContaining({
              provider: null,
              status: "pending",
              integrationId: appId,
              messageId: expect.any(String),
            }),
          },
        }),
      );
    },
  );
  it("rejects legacy receiving once the camp has selected an explicit integration", async () => {
    mocks.org.mockResolvedValue({ id: "org-1", settings: { emailReceiving: { enabled: true, provider: "ses" } } });
    expect((await receiveApplicationReply(event, "camp.playaos.app")).status).toBe(503);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("retrieves metadata-only email content, stores the conversation and atomically queues escaped text", async () => {
    expect((await receiveApplicationReply(event, "camp.playaos.app")).status).toBe(200);
    expect(mocks.fetch).toHaveBeenCalledWith(`https://api.resend.com/emails/receiving/${emailId}`, expect.anything());
    expect(mocks.values).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        applicationId: appId,
        body: "Hello <script>",
        direction: "inbound",
      }),
    );
    const statements = mocks.execute.mock.calls.map(([q]) => new PgDialect().sqlToQuery(q));
    const queued = statements.find((q) => q.sql.includes("pgmq_send"));
    expect(queued).toBeDefined();
    const payload = JSON.parse(String(queued?.params[1]));
    expect(payload).toMatchObject({
      to: "interviewer@example.com",
      orgId: "org-1",
      idempotencyKey: `application-reply/${emailId}`,
      replyTo: "applicant@example.com",
    });
    expect(payload.html).toContain("&lt;script&gt;");
    expect(mocks.values).toHaveBeenLastCalledWith(expect.objectContaining({ processingStatus: "processed" }));
    const query = mocks.application.mock.calls[0][0];
    expect(new PgDialect().sqlToQuery(query.where).params).toEqual([appId, "org-1"]);
  });
  it("records an applicant's reply on an archived event (ADR-132, playa-0i3qp.11.2.59)", async () => {
    // Arrange: the application's event is archived, so an archived-event check would refuse.
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
    mocks.application.mockResolvedValue({ id: appId, assignedInterviewerId: "interviewer-1", eventId: "event-a" });
    mocks.eventWritable.mockRejectedValue(new EventReadOnlyError("event-a"));

    // Act
    const response = await receiveApplicationReply(event, "camp.playaos.app");

    // Assert: the applicant already sent it, so it is recorded and forwarded, never refused.
    expect(response.status).toBe(200);
    expect(mocks.eventWritable).not.toHaveBeenCalled();
    expect(mocks.values).toHaveBeenCalledWith(
      expect.objectContaining({ applicationId: appId, direction: "inbound", body: "Hello <script>" }),
    );
    expect(mocks.values).toHaveBeenLastCalledWith(expect.objectContaining({ processingStatus: "processed" }));
  });
  it.each(["plain@example.com", "Display Name <plain@example.com>"])(
    "sets the interviewer reply destination to sender %s",
    async (from) => {
      expect(
        (await receiveApplicationReply({ ...event, data: { ...event.data, from } }, "camp.playaos.app")).status,
      ).toBe(200);
      const statements = mocks.execute.mock.calls.map(([q]) => new PgDialect().sqlToQuery(q));
      const queued = statements.find((q) => q.sql.includes("pgmq_send"));
      expect(JSON.parse(String(queued?.params[1])).replyTo).toBe("plain@example.com");
    },
  );
  it.each([
    "invalid",
    "first@example.com, second@example.com",
    "Name <first@example.com>\r\nBcc: other@example.com",
    `reply-${appId}@inbound.example.com`,
  ])("rejects unsafe reply destination %s before database/provider work", async (from) => {
    expect(
      (await receiveApplicationReply({ ...event, data: { ...event.data, from } }, "camp.playaos.app")).status,
    ).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("does not fetch, insert or queue a duplicate receiving ID", async () => {
    mocks.receipt.mockResolvedValue({ orgId: "org-1", processingStatus: "processed" });
    const response = await receiveApplicationReply(event, "camp.playaos.app");
    expect(await response.json()).toMatchObject({ duplicate: true });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.values).not.toHaveBeenCalled();
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });
  it("does not forward an imported conversation again when its target receipt is absent", async () => {
    mocks.message.mockResolvedValue({ id: "imported" });
    expect(await (await receiveApplicationReply(event, "camp.playaos.app")).json()).toMatchObject({ duplicate: true });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.values).not.toHaveBeenCalled();
  });
  it("resolves an old invitation through this camp's migration map", async () => {
    mocks.application
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ id: emailId, assignedInterviewerId: null });
    mocks.mapping.mockResolvedValue({ targetId: emailId });
    expect((await receiveApplicationReply(event, "camp.playaos.app")).status).toBe(200);
    expect(mocks.values).toHaveBeenCalledWith(expect.objectContaining({ applicationId: emailId, orgId: "org-1" }));
    expect(new PgDialect().sqlToQuery(mocks.mapping.mock.calls[0][0].where).params).toEqual([
      "org-1",
      "applications",
      appId,
    ]);
  });
  it("rejects cross-camp receipts without exposing content", async () => {
    mocks.receipt.mockResolvedValue({ orgId: "other-org", processingStatus: "processed" });
    expect((await receiveApplicationReply(event, "camp.playaos.app")).status).toBe(404);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("rejects an application missing from this camp before retrieving content", async () => {
    mocks.application.mockResolvedValue(undefined);
    expect((await receiveApplicationReply(event, "camp.playaos.app")).status).toBe(404);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it.each(["other@example.com", `reply-${appId}@evil.example.com`])("rejects invalid recipient %s", async (address) => {
    expect(
      (await receiveApplicationReply({ ...event, data: { ...event.data, to: [address] } }, "camp.playaos.app")).status,
    ).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("rejects ambiguous application recipients", async () => {
    const to = [...event.data.to, `reply-${emailId}@inbound.example.com`];
    expect((await receiveApplicationReply({ ...event, data: { ...event.data, to } }, "camp.playaos.app")).status).toBe(
      400,
    );
  });
  it("rejects a foreign host", async () => {
    expect((await receiveApplicationReply(event, "camp.evil.example")).status).toBe(503);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("preserves a valid bodyless reply instead of forcing endless provider retries", async () => {
    mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ id: emailId, text: null, html: null }) });
    expect((await receiveApplicationReply(event, "camp.playaos.app")).status).toBe(200);
    expect(mocks.values).toHaveBeenCalledWith(expect.objectContaining({ body: "(No message body)" }));
  });
  it("retries provider errors without recording an empty conversation", async () => {
    mocks.fetch.mockResolvedValue({ ok: false });
    expect((await receiveApplicationReply(event, "camp.playaos.app")).status).toBe(503);
    expect(mocks.values).not.toHaveBeenCalled();
  });
  it("fails the transaction when queue insertion fails, without a processed receipt", async () => {
    mocks.execute.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("queue unavailable"));
    expect((await receiveApplicationReply(event, "camp.playaos.app")).status).toBe(503);
    expect(mocks.values).toHaveBeenCalledTimes(1);
  });
  it("keeps unassigned conversations without inventing a forwarding recipient", async () => {
    mocks.application.mockResolvedValue({ id: appId, assignedInterviewerId: null });
    expect((await receiveApplicationReply(event, "camp.playaos.app")).status).toBe(200);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.values).toHaveBeenCalledTimes(2);
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});
it("retrieves replies with a dedicated credential without a global mail override", async () => {
  vi.stubEnv("RESEND_API_KEY", undefined);
  vi.stubEnv("RESEND_APPLICATION_REPLIES_API_KEY", "reply-key");
  expect((await receiveApplicationReply(event, "camp.playaos.app")).status).toBe(200);
  expect(mocks.fetch).toHaveBeenCalledWith(
    `https://api.resend.com/emails/receiving/${emailId}`,
    expect.objectContaining({ headers: { Authorization: "Bearer reply-key" } }),
  );
});
it("does not fall back to another account for an explicitly blank reply credential", async () => {
  vi.stubEnv("RESEND_APPLICATION_REPLIES_API_KEY", " ");
  expect((await receiveApplicationReply(event, "camp.playaos.app")).status).toBe(503);
  expect(mocks.fetch).not.toHaveBeenCalled();
  expect(mocks.org).not.toHaveBeenCalled();
});
