import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  transaction: vi.fn(),
  sender: vi.fn(),
  send: vi.fn(),
  log: vi.fn(),
}));
vi.mock("../insert-email-log", () => ({ insertEmailLogWithRetry: mocks.log }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logWarning: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { execute: mocks.execute, transaction: mocks.transaction } }));
vi.mock("./sender", () => ({ getConfiguredReplySender: mocks.sender }));

import { PgDialect } from "drizzle-orm/pg-core";

import { forwardApplicationReply } from "./forward";

const id = "11111111-1111-4111-8111-111111111111",
  orgId = "22222222-2222-4222-8222-222222222222";
const delivery = {
  messageId: id,
  interviewerId: id,
  integrationId: id,
  provider: "ses",
  senderFingerprint: "a".repeat(64),
  status: "pending",
  retryMode: "send-once",
  attempts: 0,
  sendBefore: new Date(Date.now() + 3_600_000).toISOString(),
};
function fixture(over: Record<string, unknown> = {}) {
  mocks.execute.mockResolvedValueOnce([{ payload: { replyDelivery: { ...delivery, ...over } } }]);
  mocks.execute.mockResolvedValueOnce([
    {
      body: "Hi <script>",
      subject: "Interview",
      from_email: "Applicant <applicant@example.com>",
      email: "interviewer@example.com",
    },
  ]);
  mocks.execute.mockResolvedValue([]);
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation((fn) => fn({ execute: mocks.execute }));
  mocks.sender.mockResolvedValue({
    provider: { name: "ses", sendEmail: mocks.send },
    from: "Camp <camp@example.com>",
    fingerprint: "a".repeat(64),
  });
  mocks.send.mockResolvedValue({ id: "provider-id" });
});
describe("configured reply forwarding", () => {
  it("does not reserve or send application replies in demo mode", async () => {
    process.env.PLAYAOS_DEMO_MODE = "1";
    await expect(forwardApplicationReply(orgId, id)).resolves.toEqual({ sent: false });
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    delete process.env.PLAYAOS_DEMO_MODE;
  });

  it("commits dispatch intent before the real provider call, then records sent", async () => {
    fixture();
    mocks.send.mockImplementation(async () => {
      const statements = mocks.execute.mock.calls.map(([q]) => new PgDialect().sqlToQuery(q));
      expect(
        statements.some((q) => q.params.some((p) => typeof p === "string" && p.includes('"status":"dispatching"'))),
      ).toBe(true);
      return { id: "ses-id" };
    });
    await expect(forwardApplicationReply(orgId, id)).resolves.toEqual({ sent: true });
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({ replyTo: "applicant@example.com", html: expect.stringContaining("&lt;script&gt;") }),
    );
    expect(mocks.send.mock.calls[0][0]).not.toHaveProperty("idempotencyKey");
    expect(mocks.log).toHaveBeenCalledWith(expect.objectContaining({ id, orgId, sesMessageId: "ses-id" }));
    const last = new PgDialect().sqlToQuery(mocks.execute.mock.calls.at(-1)?.[0]);
    expect(last.params).toContain(orgId);
    expect(last.params.some((p) => typeof p === "string" && p.includes('"status":"sent"'))).toBe(true);
  });
  it("holds an ambiguous SES send instead of creating a generic retry", async () => {
    fixture();
    mocks.send.mockRejectedValue(new Error("lost response"));
    await expect(forwardApplicationReply(orgId, id)).resolves.toEqual({ sent: false });
    const last = new PgDialect().sqlToQuery(mocks.execute.mock.calls.at(-1)?.[0]);
    expect(last.params.some((p) => typeof p === "string" && p.includes('"status":"uncertain"'))).toBe(true);
  });
  it("does not resend a stale SES dispatch after a crash", async () => {
    mocks.execute
      .mockResolvedValueOnce([
        {
          payload: {
            replyDelivery: {
              ...delivery,
              status: "dispatching",
              attemptedAt: new Date(Date.now() - 120_000).toISOString(),
            },
          },
        },
      ])
      .mockResolvedValue([]);
    await expect(forwardApplicationReply(orgId, id)).resolves.toEqual({ sent: false });
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("retries Resend using the same receipt identity", async () => {
    fixture({
      provider: "resend",
      retryMode: "provider-key",
      status: "dispatching",
      attempts: 1,
      attemptedAt: new Date(Date.now() - 120_000).toISOString(),
    });
    mocks.sender.mockResolvedValue({
      provider: { name: "resend", idempotencyWindowMs: 86_400_000, sendEmail: mocks.send },
      from: "camp@example.com",
      fingerprint: "a".repeat(64),
    });
    await forwardApplicationReply(orgId, id);
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: `application-reply/${id}` }));
  });
  it.each([
    { provider: "resend", sendBefore: new Date(Date.now() - 1).toISOString() },
    { provider: "resend", attempts: 3 },
    { status: "sent" },
    { status: "uncertain" },
    { status: "dispatching", attemptedAt: new Date().toISOString() },
  ])("does not send an expired, exhausted, settled or still leased delivery", async (over) => {
    mocks.execute
      .mockResolvedValueOnce([{ payload: { replyDelivery: { ...delivery, ...over } } }])
      .mockResolvedValue([]);
    await forwardApplicationReply(orgId, id);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("refuses provider/account changes on a pending delivery", async () => {
    fixture();
    mocks.sender.mockResolvedValue({
      provider: { name: "resend", idempotencyWindowMs: 86_400_000, sendEmail: mocks.send },
      from: "other@example.com",
      fingerprint: "b".repeat(64),
    });
    await expect(forwardApplicationReply(orgId, id)).rejects.toThrow("changed");
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

it("does not dispatch when sender preparation consumes the job budget", async () => {
  fixture();
  const deadline = Date.now() + 1000;
  const clock = vi.spyOn(Date, "now");
  mocks.sender.mockImplementation(async () => {
    clock.mockReturnValue(deadline + 1);
    return { provider: { name: "ses", sendEmail: mocks.send }, from: "camp@example.com", fingerprint: "a".repeat(64) };
  });
  try {
    await expect(forwardApplicationReply(orgId, id, deadline)).resolves.toEqual({ sent: false });
    expect(mocks.send).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
  }
});
it("retains accepted delivery even when correlation logging fails", async () => {
  fixture();
  mocks.log.mockRejectedValue(new Error("database unavailable"));
  await expect(forwardApplicationReply(orgId, id)).resolves.toEqual({ sent: true });
  expect(mocks.send).toHaveBeenCalledTimes(1);
});
