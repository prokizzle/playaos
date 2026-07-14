import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockOrgFindFirst = vi.hoisted(() => vi.fn());
const mockIntegrationFindFirst = vi.hoisted(() => vi.fn());
const mockVerifyGivebutterSignature = vi.hoisted(() => vi.fn());
const mockProcessGivebutterTicket = vi.hoisted(() => vi.fn());
const mockProcessGivebutterPayment = vi.hoisted(() => vi.fn());
const mockEnqueue = vi.hoisted(() => vi.fn());
const mockEnqueueInviteEmail = vi.hoisted(() => vi.fn());
const mockCreateMemberForOrg = vi.hoisted(() => vi.fn());
const mockGetSupabaseUserIdByEmail = vi.hoisted(() => vi.fn());
const mockProvisionMembership = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      organizations: { findFirst: (...args: unknown[]) => mockOrgFindFirst(...args) },
      givebutterIntegrations: { findFirst: (...args: unknown[]) => mockIntegrationFindFirst(...args) },
    },
  },
}));

vi.mock("@playa-os/portal-infra/webhooks/givebutter", () => ({
  verifyGivebutterSignature: (...args: unknown[]) => mockVerifyGivebutterSignature(...args),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@playa-os/portal-data/givebutter/processors/process-ticket", () => ({
  processGivebutterTicket: (...args: unknown[]) => mockProcessGivebutterTicket(...args),
  ATTENDEE_NOT_FOUND_ERROR: "Profile not found for attendee",
  PAYMENT_ORG_MISMATCH_ERROR: "Payment belongs to a different org",
}));

vi.mock("@playa-os/portal-data/members/admin", () => ({
  createMemberForOrg: (...args: unknown[]) => mockCreateMemberForOrg(...args),
}));

vi.mock("@playa-os/db/queries", () => ({
  getSupabaseUserIdByEmail: (...args: unknown[]) => mockGetSupabaseUserIdByEmail(...args),
}));

vi.mock("@playa-os/portal-data/members/provision", () => ({
  provisionMembership: (...args: unknown[]) => mockProvisionMembership(...args),
}));

vi.mock("@/lib/members/invite-email", () => ({
  enqueueInviteEmail: (...args: unknown[]) => mockEnqueueInviteEmail(...args),
}));

vi.mock("@playa-os/portal-data/givebutter/processors/process-payment", () => ({
  processGivebutterPayment: (...args: unknown[]) => mockProcessGivebutterPayment(...args),
  PAYER_NOT_FOUND_ERROR: "Profile not found for payer",
  PAYMENT_ORG_MISMATCH_ERROR: "Payment belongs to a different org",
  INVALID_PAYMENT_STATUS_ERROR: "Invalid payment status",
  INVALID_PAYLOAD_ERROR: "Invalid webhook payload",
}));

vi.mock("@playa-os/queue", () => ({
  enqueue: (...args: unknown[]) => mockEnqueue(...args),
}));

import { POST } from "./route";

function makeRequest(body: unknown = { event: "transaction.created" }): NextRequest {
  return new Request("https://camp.playaos.app/api/webhooks/givebutter", {
    method: "POST",
    headers: {
      host: "camp.playaos.app",
      signature: "test-signature",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

const ticketBody = {
  event: "ticket.created",
  data: {
    id: "ticket-1",
    email: "attendee@example.com",
    price: 250,
    title: "Base Dues",
    created_at: "2026-08-29T12:00:00.000Z",
    transaction_id: "txn-1",
  },
};

const paymentBody = {
  event: "transaction.succeeded",
  data: {
    id: "gb-txn-1",
    amount: 250,
    email: "payer@example.com",
    payment_method: "card",
    status: "succeeded",
    created_at: "2026-08-29T12:00:00.000Z",
    transactions: [{ id: "gb-txn-1", amount: 250, line_items: [] }],
  },
};

const refundBody = {
  ...paymentBody,
  data: {
    ...paymentBody.data,
    transactions: [{ id: "gb-txn-1", amount: 250, line_items: [], refunded: true }],
  },
};

const refundCreatedBody = {
  event: "refund.created",
  data: {
    id: "refund-1",
    transaction_id: "gb-txn-1",
  },
};

describe("POST /api/webhooks/givebutter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrgFindFirst.mockResolvedValue({ id: "org-1" });
    mockIntegrationFindFirst.mockResolvedValue({ webhookSecret: "org-secret" });
    mockVerifyGivebutterSignature.mockReturnValue(true);
    mockProcessGivebutterTicket.mockResolvedValue({ success: true, userId: "profile-1", category: "base_dues" });
    mockProcessGivebutterPayment.mockResolvedValue({ success: true, userId: "profile-1" });
    mockEnqueue.mockResolvedValue({ msgId: 1 });
    mockEnqueueInviteEmail.mockResolvedValue(undefined);
    mockCreateMemberForOrg.mockResolvedValue({ ok: true, value: { profileId: "new-profile-1" } });
    mockGetSupabaseUserIdByEmail.mockResolvedValue(null);
    mockProvisionMembership.mockResolvedValue({ profileId: "linked-profile-1" });
  });

  it("verifies against the per-org webhook secret and accepts a valid signature", async () => {
    const res = await POST(makeRequest());

    expect(res.status).toBe(200);
    expect(mockVerifyGivebutterSignature).toHaveBeenCalledWith(expect.any(String), "test-signature", "org-secret");
  });

  it("rejects with 401 when the org has no active integration (no env fallback)", async () => {
    mockIntegrationFindFirst.mockResolvedValueOnce(null);

    const res = await POST(makeRequest());

    expect(res.status).toBe(401);
    expect(mockVerifyGivebutterSignature).not.toHaveBeenCalled();
  });

  it("rejects with 401 when the org cannot be resolved from the host", async () => {
    mockOrgFindFirst.mockResolvedValueOnce(null);

    const res = await POST(makeRequest());

    expect(res.status).toBe(401);
    expect(mockVerifyGivebutterSignature).not.toHaveBeenCalled();
  });

  it("rejects with 401 on a signature mismatch", async () => {
    mockVerifyGivebutterSignature.mockReturnValueOnce(false);

    const res = await POST(makeRequest());

    expect(res.status).toBe(401);
  });

  it("dispatches a verified ticket.created event to the ticket processor", async () => {
    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
    expect(mockProcessGivebutterTicket).toHaveBeenCalledWith(expect.anything(), ticketBody, "org-1");
  });

  it("auto-creates a member, re-processes, and enqueues the invite when the attendee is unknown (PLA-530)", async () => {
    mockProcessGivebutterTicket
      .mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" })
      .mockResolvedValueOnce({ success: true, userId: "new-profile-1", category: "base_dues" });

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
    expect(mockCreateMemberForOrg).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", email: "attendee@example.com", role: "member", status: "invite_sent" }),
    );
    // Re-processed after the member was created so the dues line records against it.
    expect(mockProcessGivebutterTicket).toHaveBeenCalledTimes(2);
    expect(mockEnqueueInviteEmail).toHaveBeenCalledWith(expect.anything(), {
      orgId: "org-1",
      profileId: "new-profile-1",
      email: "attendee@example.com",
      name: null,
      // Origin derived from the org slug (the webhook host is camp.playaos.app), not getAppUrl().
      origin: "https://camp.playaos.app",
    });
  });

  it("links an existing Supabase user, re-processes, and invites when auto-create conflicts (PLA-826)", async () => {
    mockProcessGivebutterTicket
      .mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" })
      .mockResolvedValueOnce({ success: true, userId: "linked-profile-1", category: "base_dues" });
    mockCreateMemberForOrg.mockResolvedValueOnce({ ok: false, code: "conflict", error: "already exists" });
    mockGetSupabaseUserIdByEmail.mockResolvedValueOnce("sb-existing-1");
    mockProvisionMembership.mockResolvedValueOnce({ profileId: "linked-profile-1" });

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
    expect(mockGetSupabaseUserIdByEmail).toHaveBeenCalledWith(expect.anything(), "attendee@example.com");
    expect(mockProvisionMembership).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        supabaseUserId: "sb-existing-1",
        orgId: "org-1",
        email: "attendee@example.com",
        status: "invite_sent",
      }),
    );
    expect(mockProcessGivebutterTicket).toHaveBeenCalledTimes(2);
    expect(mockEnqueueInviteEmail).toHaveBeenCalledWith(expect.anything(), {
      orgId: "org-1",
      profileId: "linked-profile-1",
      email: "attendee@example.com",
      name: null,
      origin: "https://camp.playaos.app",
    });
  });

  it("returns 500 when linking an existing auth user fails so Givebutter retries", async () => {
    mockProcessGivebutterTicket.mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" });
    mockCreateMemberForOrg.mockResolvedValueOnce({ ok: false, code: "conflict", error: "already exists" });
    mockGetSupabaseUserIdByEmail.mockResolvedValueOnce("sb-existing-1");
    mockProvisionMembership.mockRejectedValueOnce(new Error("connection reset"));

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(500);
    expect(mockProcessGivebutterTicket).toHaveBeenCalledTimes(1);
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  it("acks without inviting when conflict and no auth user exists for the email", async () => {
    mockProcessGivebutterTicket.mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" });
    mockCreateMemberForOrg.mockResolvedValueOnce({ ok: false, code: "conflict", error: "already exists" });
    mockGetSupabaseUserIdByEmail.mockResolvedValueOnce(null);

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
    expect(mockProcessGivebutterTicket).toHaveBeenCalledTimes(1);
    expect(mockProvisionMembership).not.toHaveBeenCalled();
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  it("does not auto-create or invite when the ticket matched an existing member", async () => {
    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
    expect(mockCreateMemberForOrg).not.toHaveBeenCalled();
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  it("acks (200) even when the auto-created member's invite email fails to enqueue", async () => {
    mockProcessGivebutterTicket
      .mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" })
      .mockResolvedValueOnce({ success: true, userId: "new-profile-1", category: "base_dues" });
    mockEnqueueInviteEmail.mockRejectedValueOnce(new Error("queue down"));

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
  });

  it("returns 500 on a genuine ticket processing failure so Givebutter retries", async () => {
    mockProcessGivebutterTicket.mockResolvedValueOnce({ success: false, error: "Ticket processing failed" });

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(500);
  });

  it("returns 500 (not 200) when payment create/lookup fails so the event is retried", async () => {
    mockProcessGivebutterTicket.mockResolvedValueOnce({
      success: false,
      error: "Failed to find or create payment for transaction",
    });

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(500);
  });

  it("acks (200) a cross-org transaction-id collision so Givebutter does not retry a config anomaly", async () => {
    mockProcessGivebutterTicket.mockResolvedValueOnce({ success: false, error: "Payment belongs to a different org" });

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
  });

  it("does not dispatch non-ticket events to the ticket processor", async () => {
    const res = await POST(makeRequest());

    expect(res.status).toBe(200);
    expect(mockProcessGivebutterTicket).not.toHaveBeenCalled();
  });

  it("dispatches a verified transaction.succeeded event to the payment processor", async () => {
    const res = await POST(makeRequest(paymentBody));

    expect(res.status).toBe(200);
    expect(mockProcessGivebutterPayment).toHaveBeenCalledWith(expect.anything(), paymentBody, "org-1");
  });

  it("acks (200) non-retryable payment anomalies so Givebutter does not retry", async () => {
    for (const error of [
      "Profile not found for payer",
      "Payment belongs to a different org",
      "Invalid payment status",
      "Invalid webhook payload",
    ]) {
      mockProcessGivebutterPayment.mockResolvedValueOnce({ success: false, error });
      const res = await POST(makeRequest(paymentBody));
      expect(res.status).toBe(200);
    }
  });

  it("returns 500 on a genuine payment processing failure so Givebutter retries", async () => {
    mockProcessGivebutterPayment.mockResolvedValueOnce({ success: false, error: "Payment processing failed" });

    const res = await POST(makeRequest(paymentBody));

    expect(res.status).toBe(500);
  });

  it("enqueues a refunded transaction to the givebutter_refund queue and does not record it as a payment", async () => {
    const res = await POST(makeRequest(refundBody));

    expect(res.status).toBe(200);
    expect(mockEnqueue).toHaveBeenCalledWith(
      "givebutter_refund",
      expect.objectContaining({ type: "givebutter_refund", transactionId: "gb-txn-1", orgId: "org-1" }),
    );
    expect(mockProcessGivebutterPayment).not.toHaveBeenCalled();
  });

  it("enqueues a refund.created event to the givebutter_refund queue", async () => {
    const res = await POST(makeRequest(refundCreatedBody));

    expect(res.status).toBe(200);
    expect(mockEnqueue).toHaveBeenCalledWith(
      "givebutter_refund",
      expect.objectContaining({ type: "givebutter_refund", transactionId: "gb-txn-1", orgId: "org-1" }),
    );
    expect(mockProcessGivebutterPayment).not.toHaveBeenCalled();
  });

  it("normalizes a numeric refund.created transaction ID before enqueueing", async () => {
    const res = await POST(
      makeRequest({ ...refundCreatedBody, data: { ...refundCreatedBody.data, transaction_id: 42 } }),
    );

    expect(res.status).toBe(200);
    expect(mockEnqueue).toHaveBeenCalledWith(
      "givebutter_refund",
      expect.objectContaining({ transactionId: "42", orgId: "org-1" }),
    );
  });

  it("returns 500 when the refund enqueue fails so Givebutter retries the webhook", async () => {
    mockEnqueue.mockRejectedValueOnce(new Error("queue unavailable"));

    const res = await POST(makeRequest(refundBody));

    expect(res.status).toBe(500);
  });

  it("returns 500 when the refund.created enqueue fails so Givebutter retries the webhook", async () => {
    mockEnqueue.mockRejectedValueOnce(new Error("queue unavailable"));

    const res = await POST(makeRequest(refundCreatedBody));

    expect(res.status).toBe(500);
    expect(mockProcessGivebutterPayment).not.toHaveBeenCalled();
  });
});
