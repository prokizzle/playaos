import type { EmailLog as ApiEmailLog, WebhookLog as ApiWebhookLog, PlayaOSClient } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

import { buildAuditDomain } from "./audit";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const mockedCreateClient = vi.mocked(createClient);

const API_EMAIL: ApiEmailLog = {
  id: "e1",
  orgId: "org-1",
  userId: "u1",
  userName: "Ada Lovelace",
  emailType: "member_approved",
  subject: "Welcome",
  status: "sent",
  sentAt: "2026-08-01T00:00:00.000Z",
  openedAt: null,
  clickedAt: null,
};

const API_WEBHOOK: ApiWebhookLog = {
  id: "w1",
  orgId: "org-1",
  provider: "stripe",
  eventType: "invoice.paid",
  processingStatus: "processed",
  errorMessage: null,
  createdAt: "2026-08-01T00:00:00.000Z",
};

function fakeAuditClient(client: {
  emailLogs?: () => Promise<{ data: ApiEmailLog[]; nextCursor: string | null }>;
  webhookLogs?: () => Promise<{ data: ApiWebhookLog[]; nextCursor: string | null }>;
}): () => PlayaOSClient {
  return () => ({ audit: client }) as unknown as PlayaOSClient;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("audit domain — playaos backend (PLA-1338)", () => {
  it("maps email logs and flattens the recipient name into `user`", async () => {
    const emailLogs = vi.fn().mockResolvedValue({ data: [API_EMAIL], nextCursor: null });
    const domain = buildAuditDomain(fakeAuditClient({ emailLogs }), "playaos");

    const rows = await domain.listEmailLogs({ limit: 100 });

    expect(emailLogs).toHaveBeenCalledWith({ limit: 100 });
    expect(rows[0]).toMatchObject({
      id: "e1",
      email_type: "member_approved",
      subject: "Welcome",
      sent_at: "2026-08-01T00:00:00.000Z",
      user: { name: "Ada Lovelace" },
    });
  });

  it("maps a missing recipient name to a null user", async () => {
    const emailLogs = vi.fn().mockResolvedValue({ data: [{ ...API_EMAIL, userName: null }], nextCursor: null });
    const domain = buildAuditDomain(fakeAuditClient({ emailLogs }), "playaos");

    expect((await domain.listEmailLogs())[0].user).toBeNull();
  });

  it("maps webhook logs", async () => {
    const webhookLogs = vi.fn().mockResolvedValue({ data: [API_WEBHOOK], nextCursor: null });
    const domain = buildAuditDomain(fakeAuditClient({ webhookLogs }), "playaos");

    const rows = await domain.listWebhookLogs();

    expect(rows[0]).toMatchObject({
      id: "w1",
      provider: "stripe",
      event_type: "invoice.paid",
      processing_status: "processed",
      created_at: "2026-08-01T00:00:00.000Z",
    });
  });
});

describe("audit domain — legacy backend", () => {
  it("reads email logs through Supabase and normalizes the joined user", async () => {
    const limit = vi.fn().mockResolvedValue({
      data: [
        {
          id: "e1",
          email_type: "member_approved",
          subject: "Welcome",
          sent_at: "2026-08-01T00:00:00.000Z",
          opened_at: null,
          clicked_at: null,
          user: { name: "Ada Lovelace" },
        },
      ],
    });
    mockedCreateClient.mockResolvedValue({
      from: vi.fn(() => ({ select: vi.fn(() => ({ order: vi.fn(() => ({ limit })) })) })),
    } as never);
    const domain = buildAuditDomain(() => ({}) as PlayaOSClient, "legacy");

    const rows = await domain.listEmailLogs({ limit: 100 });

    expect(limit).toHaveBeenCalledWith(100);
    expect(rows[0].user).toEqual({ name: "Ada Lovelace" });
  });

  it("reads webhook logs through Supabase", async () => {
    const limit = vi.fn().mockResolvedValue({
      data: [
        {
          id: "w1",
          provider: "stripe",
          event_type: "invoice.paid",
          processing_status: "processed",
          error_message: null,
          created_at: "2026-08-01T00:00:00.000Z",
        },
      ],
    });
    mockedCreateClient.mockResolvedValue({
      from: vi.fn(() => ({ select: vi.fn(() => ({ order: vi.fn(() => ({ limit })) })) })),
    } as never);
    const domain = buildAuditDomain(() => ({}) as PlayaOSClient, "legacy");

    const rows = await domain.listWebhookLogs();

    expect(rows[0].provider).toBe("stripe");
  });
});
