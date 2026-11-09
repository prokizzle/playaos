import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockStoreRefund = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-data/payments/refund-inbox", () => ({ storeVerifiedRefundEvent: mockStoreRefund }));
const mockOrgFindFirst = vi.hoisted(() => vi.fn());
const mockIntegrationFindFirst = vi.hoisted(() => vi.fn());
const mockWebhookLogFindFirst = vi.hoisted(() => vi.fn());
const mockVerifyGivebutterSignature = vi.hoisted(() => vi.fn());
const mockProcessGivebutterTicket = vi.hoisted(() => vi.fn());
const mockProcessGivebutterPayment = vi.hoisted(() => vi.fn());
const mockEnqueue = vi.hoisted(() => vi.fn());
const mockEnqueueInviteEmail = vi.hoisted(() => vi.fn());
const mockCreateMemberForOrg = vi.hoisted(() => vi.fn());
const mockProvisionMembership = vi.hoisted(() => vi.fn());
const mockMatchGlobalAccountByEmail = vi.hoisted(() => vi.fn());
// Account-resolution advisory lock (route.ts); rows come back as a plain array.
const mockLockExecute = vi.hoisted(() => vi.fn());
const mockInsertReturning = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      organizations: { findFirst: (...args: unknown[]) => mockOrgFindFirst(...args) },
      givebutterIntegrations: { findFirst: (...args: unknown[]) => mockIntegrationFindFirst(...args) },
      webhookLogs: { findFirst: (...args: unknown[]) => mockWebhookLogFindFirst(...args) },
    },
    insert: () => ({
      values: () => ({
        returning: (...args: unknown[]) => mockInsertReturning(...args),
      }),
    }),
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => mockUpdateWhere(...args),
      }),
    }),
    transaction: (callback: (tx: { execute: typeof mockLockExecute }) => Promise<unknown>) =>
      callback({ execute: mockLockExecute }),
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
  ATTENDEE_AMBIGUOUS_ERROR: "Multiple profiles match attendee email",
  PAYMENT_ORG_MISMATCH_ERROR: "Payment belongs to a different org",
}));

vi.mock("@playa-os/portal-data/members/account-by-email", () => ({
  matchGlobalAccountByEmail: (...args: unknown[]) => mockMatchGlobalAccountByEmail(...args),
}));

vi.mock("@playa-os/portal-data/members/admin", () => ({
  createMemberForOrg: (...args: unknown[]) => mockCreateMemberForOrg(...args),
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

import { logWarning } from "@playa-os/portal-infra/errors/logger";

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
  // playa-0i3qp.11.5.3: provisionMembership refuses a member-tier profile with no event scope. The
  // webhook has none to give, so every profile it provisions must stay invite_sent with no scope.
  afterEach(() => {
    for (const [, input] of mockProvisionMembership.mock.calls as Array<[unknown, Record<string, unknown>]>) {
      expect(input).toMatchObject({ status: "invite_sent" });
      expect(input.scope).toBeUndefined();
    }
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mockStoreRefund.mockReset().mockResolvedValue({ stored: true });
    mockOrgFindFirst.mockResolvedValue({ id: "org-1" });
    mockIntegrationFindFirst.mockResolvedValue({ webhookSecret: "org-secret" });
    mockVerifyGivebutterSignature.mockReturnValue(true);
    mockProcessGivebutterTicket.mockResolvedValue({ success: true, userId: "profile-1", category: "base_dues" });
    mockProcessGivebutterPayment.mockResolvedValue({ success: true, userId: "profile-1" });
    mockEnqueue.mockResolvedValue({ msgId: 1 });
    mockEnqueueInviteEmail.mockResolvedValue(undefined);
    mockCreateMemberForOrg.mockResolvedValue({ ok: true, value: { profileId: "new-profile-1" } });
    mockProvisionMembership.mockResolvedValue({ profileId: "linked-profile-1" });
    mockMatchGlobalAccountByEmail.mockResolvedValue({ kind: "none" });
    mockLockExecute.mockResolvedValue([]);
    mockInsertReturning.mockResolvedValue([{ id: "log-1" }]);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("verifies against the per-org webhook secret and accepts a valid signature", async () => {
    const res = await POST(makeRequest());

    expect(res.status).toBe(200);
    expect(mockVerifyGivebutterSignature).toHaveBeenCalledWith(expect.any(String), "test-signature", "org-secret");
  });

  it("writes a webhook_logs row for a verified delivery and marks it processed (PLA-1213)", async () => {
    const res = await POST(makeRequest(paymentBody));

    expect(res.status).toBe(200);
    expect(mockInsertReturning).toHaveBeenCalled();
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockProcessGivebutterPayment).toHaveBeenCalled();
  });

  it("short-circuits as duplicate when webhook_logs already has a processed row", async () => {
    const dup = Object.assign(new Error("duplicate"), { code: "23505" });
    mockInsertReturning.mockRejectedValueOnce(dup);
    mockWebhookLogFindFirst.mockResolvedValueOnce({ id: "log-existing", processingStatus: "processed" });

    const res = await POST(makeRequest(paymentBody));

    expect(res.status).toBe(200);
    expect(mockProcessGivebutterPayment).not.toHaveBeenCalled();
    const body = await res.json();
    expect(body.duplicate).toBe(true);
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
    // First resolution misses; after the conflict, re-resolution finds the exact account.
    mockMatchGlobalAccountByEmail
      .mockResolvedValueOnce({ kind: "none" })
      .mockResolvedValueOnce({ kind: "match", row: { id: "sb-existing-1", email: "attendee@example.com" } });
    mockProvisionMembership.mockResolvedValueOnce({ profileId: "linked-profile-1" });

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
    expect(mockMatchGlobalAccountByEmail).toHaveBeenCalledTimes(2);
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
    mockMatchGlobalAccountByEmail
      .mockResolvedValueOnce({ kind: "none" })
      .mockResolvedValueOnce({ kind: "match", row: { id: "sb-existing-1", email: "attendee@example.com" } });
    mockProvisionMembership.mockRejectedValueOnce(new Error("connection reset"));

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(500);
    expect(mockProcessGivebutterTicket).toHaveBeenCalledTimes(1);
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  it("acks without inviting when conflict and no auth user exists for the email", async () => {
    mockProcessGivebutterTicket.mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" });
    mockCreateMemberForOrg.mockResolvedValueOnce({ ok: false, code: "conflict", error: "already exists" });

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
    expect(mockProcessGivebutterTicket).toHaveBeenCalledTimes(1);
    expect(mockProvisionMembership).not.toHaveBeenCalled();
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  // #1954 review: a transient failure creating the member must be retried, not acked as not-found.
  it("returns 500 when member auto-create fails internally so Givebutter retries", async () => {
    mockProcessGivebutterTicket.mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" });
    mockCreateMemberForOrg.mockResolvedValueOnce({ ok: false, code: "internal", error: "Failed to create member" });

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(500);
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  // #1954 review: concurrent deliveries with different Gmail dot-variants of a new buyer must not
  // both create an auth user. Both variants must contend for the same lock, taken before lookup.
  it("locks account resolution on the canonical address before looking the account up", async () => {
    const lockParams = async (email: string) => {
      mockLockExecute.mockClear();
      mockProcessGivebutterTicket
        .mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" })
        .mockResolvedValueOnce({ success: true, userId: "new-profile-1", category: "base_dues" });
      await POST(makeRequest({ ...ticketBody, data: { ...ticketBody.data, email } }));
      expect(mockLockExecute).toHaveBeenCalledTimes(1);
      expect(mockLockExecute.mock.invocationCallOrder[0]).toBeLessThan(
        mockMatchGlobalAccountByEmail.mock.invocationCallOrder.at(-1) ?? 0,
      );
      const [query] = mockLockExecute.mock.calls[0] ?? [];
      return (query as { queryChunks: unknown[] }).queryChunks.filter((chunk) => typeof chunk === "string");
    };

    const dotted = await lockParams("at.ten.dee@gmail.com");
    const plain = await lockParams("attendee@gmail.com");

    expect(dotted).toContain("givebutter-account:attendee@gmail.com");
    expect(plain).toEqual(dotted);
  });

  // #1954 review: the dbAdmin pool is capped at 3. The lock holder must not borrow a second
  // connection, so every lock-scoped DB step runs on the lock transaction itself.
  it("runs account lookup, member creation and linking on the lock transaction, not the pool", async () => {
    mockProcessGivebutterTicket
      .mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" })
      .mockResolvedValueOnce({ success: true, userId: "new-profile-1", category: "base_dues" });

    await POST(makeRequest(ticketBody));

    const lockTx = expect.objectContaining({ execute: mockLockExecute });
    expect(mockMatchGlobalAccountByEmail).toHaveBeenCalledWith(lockTx, "attendee@example.com");
    expect(mockCreateMemberForOrg).toHaveBeenCalledWith(expect.objectContaining({ db: lockTx }));

    mockProcessGivebutterTicket
      .mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" })
      .mockResolvedValueOnce({ success: true, userId: "linked-profile-1", category: "base_dues" });
    mockMatchGlobalAccountByEmail.mockResolvedValueOnce({
      kind: "match",
      row: { id: "sb-real", email: "attendee@example.com" },
    });

    await POST(makeRequest(ticketBody));

    expect(mockProvisionMembership).toHaveBeenCalledWith(
      lockTx,
      expect.objectContaining({ supabaseUserId: "sb-real" }),
    );
  });

  // #1954 review: a linked membership can carry a different profile email than the ticket, so the
  // dues re-process must target the resolved profile id rather than re-match on email.
  it("re-processes the ticket against the resolved profile id after linking", async () => {
    mockProcessGivebutterTicket
      .mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" })
      .mockResolvedValueOnce({ success: true, userId: "existing-profile-7", category: "base_dues" });
    mockMatchGlobalAccountByEmail.mockResolvedValueOnce({
      kind: "match",
      row: { id: "sb-real", email: "attendee@example.com" },
    });
    // provisionMembership hit its conflict and returned the membership that already existed.
    mockProvisionMembership.mockResolvedValueOnce({ profileId: "existing-profile-7" });

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
    expect(mockProcessGivebutterTicket).toHaveBeenLastCalledWith(expect.anything(), ticketBody, "org-1", {
      attendeeProfileId: "existing-profile-7",
    });
  });

  it("does not take the account lock when the ticket matched an existing member", async () => {
    await POST(makeRequest(ticketBody));

    expect(mockLockExecute).not.toHaveBeenCalled();
  });

  it("still acks (200) when member auto-create is refused for a reason a retry cannot fix", async () => {
    mockProcessGivebutterTicket.mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" });
    mockCreateMemberForOrg.mockResolvedValueOnce({ ok: false, code: "plan_limit", error: "Member limit reached" });

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
  });

  // PLA-1186 / WAFW-462: a Gmail dot-variant must link the real account, not mint a phantom.
  it("links a Gmail dot-variant buyer to their existing account instead of creating one", async () => {
    mockProcessGivebutterTicket
      .mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" })
      .mockResolvedValueOnce({ success: true, userId: "linked-profile-1", category: "base_dues" });
    mockMatchGlobalAccountByEmail.mockResolvedValueOnce({
      kind: "match",
      row: { id: "sb-real", email: "attendee@gmail.com" },
    });
    const dotted = { ...ticketBody, data: { ...ticketBody.data, email: "at.tendee@gmail.com" } };

    const res = await POST(makeRequest(dotted));

    expect(res.status).toBe(200);
    expect(mockMatchGlobalAccountByEmail).toHaveBeenCalledWith(expect.anything(), "at.tendee@gmail.com");
    expect(mockCreateMemberForOrg).not.toHaveBeenCalled();
    // Linked under the account's own address, so the profile matches the login.
    expect(mockProvisionMembership).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ supabaseUserId: "sb-real", email: "attendee@gmail.com", orgId: "org-1" }),
    );
    expect(mockEnqueueInviteEmail).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ profileId: "linked-profile-1", email: "attendee@gmail.com" }),
    );
    expect(mockProcessGivebutterTicket).toHaveBeenCalledTimes(2);
  });

  it("acks without creating or linking when the buyer matches several accounts", async () => {
    mockProcessGivebutterTicket.mockResolvedValueOnce({ success: false, error: "Profile not found for attendee" });
    mockMatchGlobalAccountByEmail.mockResolvedValueOnce({ kind: "ambiguous", candidates: 2 });

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
    expect(mockCreateMemberForOrg).not.toHaveBeenCalled();
    expect(mockProvisionMembership).not.toHaveBeenCalled();
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
    expect(mockProcessGivebutterTicket).toHaveBeenCalledTimes(1);
  });

  it("acks (200) without creating a member when the processor finds several matching profiles", async () => {
    mockProcessGivebutterTicket.mockResolvedValueOnce({
      success: false,
      error: "Multiple profiles match attendee email",
    });

    const res = await POST(makeRequest(ticketBody));

    expect(res.status).toBe(200);
    expect(mockMatchGlobalAccountByEmail).not.toHaveBeenCalled();
    expect(mockCreateMemberForOrg).not.toHaveBeenCalled();
  });

  it("acks and logs a payment whose payer matched several profiles", async () => {
    mockProcessGivebutterPayment.mockResolvedValueOnce({ success: true, userId: null, ambiguousPayer: true });

    const res = await POST(makeRequest(paymentBody));

    expect(res.status).toBe(200);
    expect(vi.mocked(logWarning)).toHaveBeenCalledWith(
      expect.stringContaining("several profiles"),
      expect.objectContaining({ extra: expect.objectContaining({ transactionId: "gb-txn-1" }) }),
    );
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

  it("persists the verified refund before enqueueing and retries on inbox failure", async () => {
    mockStoreRefund.mockRejectedValueOnce(new Error("database offline"));
    const res = await POST(makeRequest(refundCreatedBody));
    expect(res.status).toBe(500);
    expect(mockStoreRefund).toHaveBeenCalledWith("org-1", refundCreatedBody);
    expect(mockEnqueue).not.toHaveBeenCalled();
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
