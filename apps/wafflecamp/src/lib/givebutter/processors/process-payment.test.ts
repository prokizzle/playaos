import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { sendEmail } from "@/lib/email/client";
import { sendPush } from "@/lib/notifications/push";
import type { GivebutterPayload } from "@/lib/webhooks/givebutter";

import { processGivebutterPayment } from "./process-payment";
import type { ProcessorDeps } from "./types";

vi.mock("@/lib/analytics", () => ({
  EVENTS: { PAYMENT_RECEIVED: "Payment Received" },
  identifyFromDb: vi.fn(),
  track: vi.fn(),
}));

vi.mock("@/lib/email/templates/payment-confirmation", () => ({
  PaymentConfirmationEmail: vi.fn(() => "mock-payment-email"),
}));

vi.mock("@/lib/email/templates/donation-thanks", () => ({
  DonationThanksEmail: vi.fn(() => "mock-donation-email"),
}));

vi.mock("@/lib/storyblok/email-content", () => ({
  getEmailSendProps: vi
    .fn()
    .mockResolvedValue({ subject: "Donation thanks", baseContent: null, templateContent: null }),
}));

vi.mock("@/lib/payments/activate-if-paid", () => ({ activateIfPaid: vi.fn().mockResolvedValue(false) }));

vi.mock("@/lib/payments/member-dues-status", () => ({
  getMemberDuesStatus: vi.fn().mockResolvedValue({ data: { has_paid_base_dues: false }, error: null }),
}));

vi.mock("@/lib/app-url", () => ({ getAppUrl: () => "http://localhost:3000" }));

vi.mock("@/lib/email/client", () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@/lib/notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: vi.fn(),
}));

interface MockChainResult {
  data: unknown;
  error: { message: string; code?: string } | null;
}

type GivebutterTransaction = NonNullable<GivebutterPayload["data"]["transactions"]>[number];

/** Fixture payloads always carry transactions, so tests can index into them directly. */
type GivebutterPayloadWithTransactions = GivebutterPayload & {
  data: { transactions: GivebutterTransaction[] };
};

const PAYER = { id: "payer-id", name: "Alice Payer", email: "alice@example.com", status: "approved" };

interface MockChain extends Promise<MockChainResult> {
  eq: Mock<() => MockChain>;
  in: Mock<() => MockChain>;
  insert: Mock<() => MockChain>;
  is: Mock<() => MockChain>;
  limit: Mock<() => Promise<MockChainResult>>;
  maybeSingle: Mock<() => Promise<MockChainResult>>;
  select: Mock<() => MockChain>;
  single: Mock<() => Promise<MockChainResult>>;
  update: Mock<() => MockChain>;
  upsert: Mock<() => MockChain>;
}

const makeChain = (result: MockChainResult): MockChain => {
  let chain: MockChain;
  chain = Object.assign(Promise.resolve(result), {
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    is: vi.fn(() => chain),
    limit: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    select: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
    update: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
  });
  return chain;
};

const makeDeps = (admin: unknown, client: Partial<ProcessorDeps["client"]> = {}): ProcessorDeps => ({
  admin: admin as ProcessorDeps["admin"],
  client: {
    getDiscountCode: vi.fn(),
    ...client,
  } as unknown as ProcessorDeps["client"],
  sendEmail,
  sendPush,
  logInfo: vi.fn(),
  logError: vi.fn(),
  logWarning: vi.fn(),
});

const makeDonationPayload = (): GivebutterPayloadWithTransactions => ({
  event: "transaction.succeeded" as const,
  data: {
    id: "txn-donation-1",
    amount: 50,
    email: PAYER.email,
    first_name: "Alice",
    last_name: "Payer",
    payment_method: "card",
    status: "succeeded",
    created_at: "2026-01-15T00:00:00Z",
    transactions: [
      {
        id: "txn-donation-1",
        amount: 50,
        line_items: [{ type: "ticket", description: "Donation", price: 50, discount: 0, total: 50, quantity: 1 }],
        refunded: false,
        fee_covered: false,
      },
    ],
  },
});

const makeDiscountPayload = (): GivebutterPayloadWithTransactions => ({
  event: "transaction.succeeded" as const,
  data: {
    id: "txn-discount-1",
    amount: 595,
    email: PAYER.email,
    first_name: "Alice",
    last_name: "Payer",
    payment_method: "card",
    status: "succeeded",
    created_at: "2026-01-15T00:00:00Z",
    transactions: [
      {
        id: "txn-discount-1",
        amount: 595,
        line_items: [{ type: "ticket", description: "Base Dues", price: 995, discount: 400, total: 595, quantity: 1 }],
        refunded: false,
        fee_covered: false,
      },
    ],
  },
});

const makeDiscountAdmin = ({
  scholarship = {
    id: "scholarship-1",
    status: "assigned",
    givebutter_discount_code_id: 123,
    discount_amount: 400,
  },
}: {
  scholarship?: {
    id: string;
    status: "assigned" | "used";
    givebutter_discount_code_id: number | null;
    discount_amount: number;
  } | null;
} = {}) => {
  const scholarshipUpdate = vi.fn(() => makeChain({ data: null, error: null }));

  const from = vi.fn((table: string) => {
    if (table === "webhook_logs") {
      return {
        insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    }
    if (table === "profiles") {
      return {
        select: vi.fn(() => makeChain({ data: PAYER, error: null })),
      };
    }
    if (table === "payments") {
      return {
        // Demotion-guard lookup: no existing row by default.
        select: vi.fn(() => makeChain({ data: null, error: null })),
        upsert: vi.fn(() => makeChain({ data: { id: "pay-1" }, error: null })),
      };
    }
    if (table === "dues_payments") {
      return {
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        select: vi.fn(() => makeChain({ data: [], error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    }
    if (table === "scholarships") {
      return {
        select: vi.fn(() => makeChain({ data: scholarship, error: null })),
        update: scholarshipUpdate,
      };
    }
    if (table === "givebutter_active_tier") {
      return {
        select: vi.fn(() => makeChain({ data: { campaign_id: 999 }, error: null })),
      };
    }
    return {
      insert: vi.fn(() => makeChain({ data: null, error: null })),
      select: vi.fn(() => makeChain({ data: null, error: null })),
      update: vi.fn(() => makeChain({ data: null, error: null })),
    };
  });

  return { from, scholarshipUpdate };
};

describe("processGivebutterPayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns success and sends donation thanks email for donation-only payments", async () => {
    let duesPaymentsSelectCount = 0;
    let profilesSelectCount = 0;
    const webhookLogInsert = vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null }));

    const from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: webhookLogInsert,
          select: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") {
        profilesSelectCount += 1;
        if (profilesSelectCount === 1) {
          return { select: vi.fn(() => makeChain({ data: PAYER, error: null })) };
        }
        return {
          select: vi.fn(() => makeChain({ data: { id: PAYER.id, name: PAYER.name, email: PAYER.email }, error: null })),
        };
      }
      if (table === "payments") {
        return {
          upsert: vi.fn(() => makeChain({ data: { id: "pay-1" }, error: null })),
        };
      }
      if (table === "dues_payments") {
        duesPaymentsSelectCount += 1;
        if (duesPaymentsSelectCount === 1) {
          return {
            select: vi.fn(() => makeChain({ data: [], error: null })),
            insert: vi.fn(() => makeChain({ data: null, error: null })),
          };
        }
        return {
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          select: vi.fn(() => makeChain({ data: [{ user_id: PAYER.id }], error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeDonationPayload();
    const rawPayload = JSON.stringify({ id: "activity-payment-1", ...payload });
    const result = await processGivebutterPayment(makeDeps({ from }), payload, rawPayload);

    expect(result).toMatchObject({ success: true, userId: PAYER.id });
    expect(webhookLogInsert).toHaveBeenCalledWith(
      expect.objectContaining({ givebutter_activity_id: "activity-payment-1" }),
    );
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ emailType: "donation_thanks", to: PAYER.email }));
    expect(sendPush).toHaveBeenCalled();
  });

  it("records a pending payment but defers member notifications until it settles", async () => {
    const { from } = makeDiscountAdmin({ scholarship: null });
    const payload: GivebutterPayload = {
      event: "transaction.succeeded" as const,
      data: {
        id: "txn-pending-ach",
        amount: 1747,
        email: PAYER.email,
        first_name: "Alice",
        last_name: "Payer",
        payment_method: "ach",
        // Unsettled ACH: Givebutter sends transaction.succeeded with status "pending".
        status: "pending",
        created_at: "2026-01-15T00:00:00Z",
        transactions: [
          {
            id: "txn-pending-ach",
            amount: 1747,
            refunded: false,
            fee_covered: false,
            line_items: [
              { type: "ticket", description: "W&H Standard Dues", price: 1747, discount: 0, total: 1747, quantity: 1 },
            ],
          },
        ],
      },
    };

    const result = await processGivebutterPayment(makeDeps({ from }), payload, JSON.stringify(payload));

    // Payment + dues are recorded, but no member-facing notifications fire yet.
    expect(result).toMatchObject({ success: true, userId: PAYER.id });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
  });

  it("does not demote a succeeded payment when a stale pending webhook is replayed", async () => {
    const upsertInputs: Array<{ payment_status?: string }> = [];
    const from = vi.fn((table: string) => {
      if (table === "payments") {
        return {
          // Existing row is already terminal (succeeded).
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(() => Promise.resolve({ data: { payment_status: "succeeded" }, error: null })),
            })),
          })),
          upsert: vi.fn((input: { payment_status?: string }) => {
            upsertInputs.push(input);
            return {
              select: vi.fn(() => ({
                single: vi.fn(() => Promise.resolve({ data: { id: "pay-1" }, error: null })),
              })),
            };
          }),
        };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => makeChain({ data: PAYER, error: null })) };
      }
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          select: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      if (table === "dues_payments") {
        return {
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          select: vi.fn(() => makeChain({ data: [], error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    // Stale replay: event is transaction.succeeded but data.status is still pending.
    const payload: GivebutterPayload = {
      event: "transaction.succeeded" as const,
      data: {
        id: "txn-stale",
        amount: 1747,
        email: PAYER.email,
        first_name: "Alice",
        last_name: "Payer",
        payment_method: "ach",
        status: "pending",
        created_at: "2026-01-15T00:00:00Z",
        transactions: [{ id: "txn-stale", amount: 1747, refunded: false, fee_covered: false, line_items: [] }],
      },
    };

    const result = await processGivebutterPayment(makeDeps({ from }), payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true });
    // The upsert keeps the terminal status instead of writing pending.
    expect(upsertInputs[0]?.payment_status).toBe("succeeded");
  });

  it("API-verifies discount and flips scholarship to used when Givebutter shows used > 0", async () => {
    const { from, scholarshipUpdate } = makeDiscountAdmin();
    const getDiscountCode = vi.fn().mockResolvedValue({
      id: 123,
      campaign_id: 42,
      code: "TEST",
      type: "fixed",
      amount: 400,
      used: 1,
      uses: 1,
      active: false,
      starts_at: null,
      expires_at: null,
      created_at: "2026-06-03 21:23:19",
      updated_at: "2026-06-03 22:39:44",
    });

    const payload = makeDiscountPayload();
    const result = await processGivebutterPayment(
      makeDeps({ from }, { getDiscountCode }),
      payload,
      JSON.stringify(payload),
    );

    expect(result).toMatchObject({ success: true, userId: PAYER.id });
    expect(getDiscountCode).toHaveBeenCalledWith(999, 123);
    expect(scholarshipUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "used",
        givebutter_used: 1,
        givebutter_active: false,
        givebutter_last_synced_at: expect.any(String),
      }),
    );
  });

  it("throws for Givebutter API failures so scholarship sync can be retried", async () => {
    const { from, scholarshipUpdate } = makeDiscountAdmin();
    const getDiscountCode = vi.fn().mockRejectedValue(new Error("Givebutter unavailable"));
    const deps = makeDeps({ from }, { getDiscountCode });

    const payload = makeDiscountPayload();

    await expect(processGivebutterPayment(deps, payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to sync scholarship discount from Givebutter: Givebutter unavailable",
    );
    expect(deps.logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "processGivebutterPayment.getDiscountCode" }),
    );
    expect(scholarshipUpdate).not.toHaveBeenCalled();
  });

  it("logs warning when discount applies without an assigned scholarship", async () => {
    const { from, scholarshipUpdate } = makeDiscountAdmin({ scholarship: null });
    const deps = makeDeps({ from }, { getDiscountCode: vi.fn() });

    const payload = makeDiscountPayload();
    await processGivebutterPayment(deps, payload, JSON.stringify(payload));

    expect(deps.logWarning).toHaveBeenCalledWith(
      "Discount on payment without matching assigned scholarship",
      expect.objectContaining({ action: "processGivebutterPayment.discount" }),
    );
    expect(scholarshipUpdate).not.toHaveBeenCalled();
  });

  it("treats discounted payment replay for an already-used scholarship as idempotent", async () => {
    const { from, scholarshipUpdate } = makeDiscountAdmin({
      scholarship: {
        id: "scholarship-1",
        status: "used",
        givebutter_discount_code_id: 123,
        discount_amount: 400,
      },
    });
    const getDiscountCode = vi.fn();
    const deps = makeDeps({ from }, { getDiscountCode });

    const payload = makeDiscountPayload();
    await processGivebutterPayment(deps, payload, JSON.stringify(payload));

    expect(getDiscountCode).not.toHaveBeenCalled();
    expect(deps.logWarning).not.toHaveBeenCalledWith(
      "Discount on payment without matching assigned scholarship",
      expect.anything(),
    );
    expect(scholarshipUpdate).not.toHaveBeenCalled();
  });

  it("skips scholarship sync when payment discount does not match scholarship amount", async () => {
    const { from, scholarshipUpdate } = makeDiscountAdmin();
    const getDiscountCode = vi.fn();
    const deps = makeDeps({ from }, { getDiscountCode });

    const payload = makeDiscountPayload();
    payload.data.transactions[0].line_items = [
      { type: "ticket", description: "Base Dues", price: 995, discount: 50, total: 945, quantity: 1 },
    ];
    payload.data.amount = 945;
    payload.data.transactions[0].amount = 945;

    await processGivebutterPayment(deps, payload, JSON.stringify(payload));

    expect(deps.logWarning).toHaveBeenCalledWith(
      "Discount on payment does not match scholarship amount; skipping scholarship sync",
      expect.objectContaining({ action: "processGivebutterPayment.discountAmountMismatch" }),
    );
    expect(getDiscountCode).not.toHaveBeenCalled();
    expect(scholarshipUpdate).not.toHaveBeenCalled();
  });

  it("logs warning when discount applies but Givebutter code shows used = 0", async () => {
    const { from, scholarshipUpdate } = makeDiscountAdmin();
    const getDiscountCode = vi.fn().mockResolvedValue({
      id: 123,
      campaign_id: 42,
      code: "TEST",
      type: "fixed",
      amount: 400,
      used: 0,
      uses: 1,
      active: true,
      starts_at: null,
      expires_at: null,
      created_at: "2026-06-03 21:23:19",
      updated_at: "2026-06-03 22:39:44",
    });
    const deps = makeDeps({ from }, { getDiscountCode });

    const payload = makeDiscountPayload();
    await processGivebutterPayment(deps, payload, JSON.stringify(payload));

    expect(deps.logWarning).toHaveBeenCalledWith(
      "Discount on payment but member's scholarship code shows used=0",
      expect.objectContaining({ action: "processGivebutterPayment.discountMismatch" }),
    );
    expect(scholarshipUpdate).not.toHaveBeenCalled();
  });

  it("throws when the demotion-guard lookup fails instead of writing pending", async () => {
    const from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          select: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => makeChain({ data: PAYER, error: null })) };
      }
      if (table === "payments") {
        return {
          select: vi.fn(() => makeChain({ data: null, error: { message: "lookup boom" } })),
          upsert: vi.fn(() => makeChain({ data: { id: "pay-1" }, error: null })),
        };
      }
      return {
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeDonationPayload();
    payload.data.status = "pending";

    await expect(processGivebutterPayment(makeDeps({ from }), payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to look up payment status for demotion guard",
    );
  });

  describe("payer not in profiles (public donor)", () => {
    // Givebutter campaigns accept money from anyone, so a payer with no profile
    // is normal, not a failure. Throwing 500s the webhook and Givebutter (plus
    // our reconciliation cron) replays it forever — WAFFLES-ADMIN-84.
    const makeUnmatchedAdmin = () => {
      const paymentsUpsert = vi.fn(() => makeChain({ data: { id: "pay-unmatched" }, error: null }));
      const paymentsInsert = vi.fn(() => makeChain({ data: null, error: null }));
      const webhookLogUpdate = vi.fn(() => makeChain({ data: null, error: null }));

      const from = vi.fn((table: string) => {
        if (table === "webhook_logs") {
          return {
            insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
            select: vi.fn(() => makeChain({ data: null, error: null })),
            update: webhookLogUpdate,
          };
        }
        if (table === "profiles") {
          // No profile matches the donor's email.
          return { select: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        if (table === "payments") {
          return {
            // No existing payment row, so no captured user_id to fall back to.
            select: vi.fn(() => makeChain({ data: null, error: null })),
            insert: paymentsInsert,
            update: vi.fn(() => makeChain({ data: [{ id: "pay-unmatched" }], error: null })),
            upsert: paymentsUpsert,
          };
        }
        return {
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          select: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      });

      return { from, paymentsUpsert, paymentsInsert, webhookLogUpdate };
    };

    it("records the payment with no user instead of throwing", async () => {
      const { from, paymentsUpsert } = makeUnmatchedAdmin();
      const deps = makeDeps({ from });
      const payload = makeDonationPayload();

      const result = await processGivebutterPayment(deps, payload, JSON.stringify(payload));

      expect(result).toMatchObject({ success: true, unmatched: true });
      expect(paymentsUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ user_id: null, givebutter_transaction_id: "txn-donation-1", amount: 50 }),
        expect.objectContaining({ onConflict: "givebutter_transaction_id" }),
      );
    });

    it("marks the webhook log processed so Givebutter stops retrying", async () => {
      const { from, webhookLogUpdate } = makeUnmatchedAdmin();
      const payload = makeDonationPayload();

      await processGivebutterPayment(makeDeps({ from }), payload, JSON.stringify(payload));

      expect(webhookLogUpdate).toHaveBeenCalledWith(expect.objectContaining({ processing_status: "processed" }));
    });

    it("warns without leaking the payer email", async () => {
      const { from } = makeUnmatchedAdmin();
      const deps = makeDeps({ from });
      const payload = makeDonationPayload();

      await processGivebutterPayment(deps, payload, JSON.stringify(payload));

      expect(deps.logWarning).toHaveBeenCalledWith(
        expect.stringContaining("no matching profile"),
        expect.objectContaining({
          action: "processGivebutterPayment.unmatchedPayer",
          extra: expect.objectContaining({ transaction_id: "txn-donation-1" }),
        }),
      );
      expect(deps.logError).not.toHaveBeenCalled();
      const warned = JSON.stringify(vi.mocked(deps.logWarning).mock.calls);
      expect(warned).not.toContain(PAYER.email);
    });

    it("sends no member email or push for an unmatched payer", async () => {
      const { from } = makeUnmatchedAdmin();
      const payload = makeDonationPayload();

      await processGivebutterPayment(makeDeps({ from }), payload, JSON.stringify(payload));

      expect(sendEmail).not.toHaveBeenCalled();
      expect(sendPush).not.toHaveBeenCalled();
    });

    it("records a refund for an unmatched payer with no local payment row", async () => {
      const { from, paymentsInsert } = makeUnmatchedAdmin();
      const payload = makeDonationPayload();
      payload.data.transactions[0] = {
        ...payload.data.transactions[0],
        refunded: true,
        refunded_at: "2026-02-01T00:00:00Z",
      } as (typeof payload.data.transactions)[number];

      const result = await processGivebutterPayment(makeDeps({ from }), payload, JSON.stringify(payload));

      expect(result).toMatchObject({ success: true, refund: true, unmatched: true });
      expect(paymentsInsert).toHaveBeenCalledWith(
        expect.objectContaining({ user_id: null, payment_status: "refunded" }),
      );
    });

    it("refunds an existing unattributed payment row without member side effects", async () => {
      const paymentsUpdate = vi.fn(() => makeChain({ data: [{ id: "pay-unmatched" }], error: null }));
      const from = vi.fn((table: string) => {
        if (table === "webhook_logs") {
          return {
            insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
            select: vi.fn(() => makeChain({ data: null, error: null })),
            update: vi.fn(() => makeChain({ data: null, error: null })),
          };
        }
        if (table === "profiles") {
          return { select: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        if (table === "payments") {
          return {
            // The row exists but was recorded with no user (public donation).
            select: vi.fn(() => makeChain({ data: { id: "pay-unmatched", user_id: null }, error: null })),
            update: paymentsUpdate,
          };
        }
        return {
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          select: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      });

      const payload = makeDonationPayload();
      payload.data.transactions[0] = {
        ...payload.data.transactions[0],
        refunded: true,
        refunded_at: "2026-02-01T00:00:00Z",
      } as (typeof payload.data.transactions)[number];

      const result = await processGivebutterPayment(makeDeps({ from }), payload, JSON.stringify(payload));

      expect(result).toMatchObject({ success: true, refund: true, unmatched: true });
      expect(paymentsUpdate).toHaveBeenCalledWith(expect.objectContaining({ payment_status: "refunded" }));
      expect(sendEmail).not.toHaveBeenCalled();
    });

    it("refuses to refund an attributed row whose profile is missing", async () => {
      const from = vi.fn((table: string) => {
        if (table === "webhook_logs") {
          return {
            insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
            select: vi.fn(() => makeChain({ data: null, error: null })),
            update: vi.fn(() => makeChain({ data: null, error: null })),
          };
        }
        if (table === "profiles") {
          // Neither the email nor the row's user_id resolves to a profile.
          return { select: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        if (table === "payments") {
          return {
            select: vi.fn(() => makeChain({ data: { id: "pay-orphan", user_id: "ghost-user" }, error: null })),
            update: vi.fn(() => makeChain({ data: [{ id: "pay-orphan" }], error: null })),
          };
        }
        return {
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          select: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      });

      const payload = makeDonationPayload();
      payload.data.transactions[0] = {
        ...payload.data.transactions[0],
        refunded: true,
        refunded_at: "2026-02-01T00:00:00Z",
      } as (typeof payload.data.transactions)[number];

      await expect(processGivebutterPayment(makeDeps({ from }), payload, JSON.stringify(payload))).rejects.toThrow(
        "which has no profile",
      );
    });

    it("does not attribute a refund on an unattributed row to a later same-email profile", async () => {
      const paymentsUpdate = vi.fn(() => makeChain({ data: [{ id: "pay-unmatched" }], error: null }));
      const from = vi.fn((table: string) => {
        if (table === "webhook_logs") {
          return {
            insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
            select: vi.fn(() => makeChain({ data: null, error: null })),
            update: vi.fn(() => makeChain({ data: null, error: null })),
          };
        }
        if (table === "profiles") {
          // A profile now exists on the donor's email — it must NOT inherit this refund.
          return { select: vi.fn(() => makeChain({ data: PAYER, error: null })) };
        }
        if (table === "payments") {
          return {
            select: vi.fn(() => makeChain({ data: { id: "pay-unmatched", user_id: null }, error: null })),
            update: paymentsUpdate,
          };
        }
        return {
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          select: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      });

      const payload = makeDonationPayload();
      payload.data.transactions[0] = {
        ...payload.data.transactions[0],
        refunded: true,
        refunded_at: "2026-02-01T00:00:00Z",
      } as (typeof payload.data.transactions)[number];

      const result = await processGivebutterPayment(makeDeps({ from }), payload, JSON.stringify(payload));

      expect(result).toMatchObject({ success: true, refund: true, unmatched: true });
      expect(result).not.toHaveProperty("userId");
      expect(sendEmail).not.toHaveBeenCalled();
      expect(sendPush).not.toHaveBeenCalled();
    });

    it("does not demote an unmatched payment when a stale pending webhook is replayed", async () => {
      const upsertInputs: Array<{ payment_status?: string }> = [];
      const from = vi.fn((table: string) => {
        if (table === "webhook_logs") {
          return {
            insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
            select: vi.fn(() => makeChain({ data: null, error: null })),
            update: vi.fn(() => makeChain({ data: null, error: null })),
          };
        }
        if (table === "profiles") {
          return { select: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        if (table === "payments") {
          return {
            // Existing unattributed row already reached a terminal status.
            select: vi.fn(() => makeChain({ data: { payment_status: "succeeded", user_id: null }, error: null })),
            upsert: vi.fn((input: { payment_status?: string }) => {
              upsertInputs.push(input);
              return makeChain({ data: { id: "pay-unmatched" }, error: null });
            }),
          };
        }
        return {
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          select: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      });

      const payload = makeDonationPayload();
      payload.data.status = "pending";

      const result = await processGivebutterPayment(makeDeps({ from }), payload, JSON.stringify(payload));

      expect(result).toMatchObject({ success: true, unmatched: true });
      expect(upsertInputs[0]?.payment_status).toBe("succeeded");
    });

    it("logs when the webhook log cannot be marked processed", async () => {
      const { from: baseFrom } = makeUnmatchedAdmin();
      const from = vi.fn((table: string) => {
        if (table === "webhook_logs") {
          return {
            insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
            select: vi.fn(() => makeChain({ data: null, error: null })),
            update: vi.fn(() => makeChain({ data: null, error: { message: "update failed" } })),
          };
        }
        return baseFrom(table);
      });

      const deps = makeDeps({ from });
      const payload = makeDonationPayload();

      const result = await processGivebutterPayment(deps, payload, JSON.stringify(payload));

      expect(result).toMatchObject({ success: true, unmatched: true });
      expect(deps.logError).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining("Failed to mark webhook log processed") }),
        expect.objectContaining({ action: "processGivebutterPayment.markWebhookLogProcessed" }),
      );
    });
  });
});
