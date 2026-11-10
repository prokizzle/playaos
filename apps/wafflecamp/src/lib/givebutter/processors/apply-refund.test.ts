import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { identifyFromDb } from "@/lib/analytics";
import { notifyAdminsOfMemberChange } from "@/lib/notifications/logistics";

import { applyRefundToPayment } from "./apply-refund";
import type { ProcessorDeps } from "./types";

vi.mock("@/lib/analytics", () => ({
  identifyFromDb: vi.fn(),
}));

vi.mock("@/lib/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: vi.fn(),
}));

interface MockChainResult {
  data: unknown;
  error: { message: string; code?: string } | null;
}

interface MockChain extends Promise<MockChainResult> {
  eq: Mock<() => MockChain>;
  in: Mock<() => MockChain>;
  select: Mock<() => MockChain>;
  single: Mock<() => Promise<MockChainResult>>;
  maybeSingle: Mock<() => Promise<MockChainResult>>;
  update: Mock<() => MockChain>;
}

const makeChain = (result: MockChainResult): MockChain => {
  let chain: MockChain;
  chain = Object.assign(Promise.resolve(result), {
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    select: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    update: vi.fn(() => chain),
  });
  return chain;
};

const makeDeps = (admin: unknown): ProcessorDeps => ({
  admin: admin as ProcessorDeps["admin"],
  client: {} as unknown as ProcessorDeps["client"],
  sendEmail: vi.fn(),
  sendPush: vi.fn(),
  logInfo: vi.fn(),
  logError: vi.fn(),
  logWarning: vi.fn(),
});

describe("applyRefundToPayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("marks payment and dues refunded, identifies affected users, and notifies admins", async () => {
    const paymentClaim = makeChain({ data: [{ id: "payment-id" }], error: null });
    const from = vi.fn((table: string) => {
      if (table === "payments") {
        return { update: vi.fn(() => paymentClaim) };
      }
      if (table === "dues_payments") {
        return {
          update: vi.fn(() =>
            makeChain({
              data: [
                { user_id: "payer-id", dues_type: "base_dues" },
                { user_id: "other-id", dues_type: "rv_30amp" },
              ],
              error: null,
            }),
          ),
        };
      }
      if (table === "bike_rentals") {
        return { select: vi.fn(() => makeChain({ data: [], error: null })) };
      }
      if (table === "scholarships") {
        return { select: vi.fn(() => makeChain({ data: null, error: null })) };
      }
      return { select: vi.fn(() => makeChain({ data: null, error: null })) };
    });

    const result = await applyRefundToPayment(
      makeDeps({ from }),
      "payment-id",
      { id: "payer-id", name: "Alice", email: "alice@example.com", status: "active" },
      "2026-02-01T00:00:00Z",
      "txn-1",
      200,
    );

    expect(result).toEqual({ skipped: false });
    expect(paymentClaim.in).toHaveBeenCalledWith("payment_status", ["succeeded", "pending"]);
    expect(identifyFromDb).toHaveBeenCalledWith("payer-id");
    expect(identifyFromDb).toHaveBeenCalledWith("other-id");
    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        memberId: "payer-id",
        changeType: "Payment Refund",
        changeDetails: expect.arrayContaining([expect.stringContaining("txn-1")]),
      }),
    );
  });

  it("returns skipped:true when payment claim returns no rows", async () => {
    const from = vi.fn((table: string) => {
      if (table === "payments") {
        return {
          update: vi.fn(() => makeChain({ data: [], error: null })),
          select: vi.fn(() => makeChain({ data: { payment_status: "refunded" }, error: null })),
        };
      }
      return { select: vi.fn(() => makeChain({ data: null, error: null })) };
    });
    const deps = makeDeps({ from });

    const result = await applyRefundToPayment(
      deps,
      "payment-id",
      { id: "payer-id", name: "Alice", email: "alice@example.com", status: "active" },
      "2026-02-01T00:00:00Z",
      "txn-1",
      200,
    );

    expect(result).toEqual({ skipped: true });
    expect(from).not.toHaveBeenCalledWith("dues_payments");
    expect(from).not.toHaveBeenCalledWith("scholarships");
    expect(identifyFromDb).not.toHaveBeenCalled();
    expect(notifyAdminsOfMemberChange).not.toHaveBeenCalled();
    expect(deps.logInfo).toHaveBeenCalledWith(
      "Payment payment-id already refunded, skipping",
      expect.objectContaining({ action: "applyRefundToPayment" }),
    );
  });

  it("throws when payment claim misses and payment row is missing", async () => {
    const from = vi.fn((table: string) => {
      if (table === "payments") {
        return {
          update: vi.fn(() => makeChain({ data: [], error: null })),
          select: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      return { select: vi.fn(() => makeChain({ data: null, error: null })) };
    });

    await expect(
      applyRefundToPayment(
        makeDeps({ from }),
        "missing-payment",
        { id: "payer-id", name: "Alice", email: "alice@example.com", status: "active" },
        "2026-02-01T00:00:00Z",
      ),
    ).rejects.toThrow("Payment not found: missing-payment");
  });

  it("warns and skips when payment status is not claimable", async () => {
    const from = vi.fn((table: string) => {
      if (table === "payments") {
        return {
          update: vi.fn(() => makeChain({ data: [], error: null })),
          select: vi.fn(() => makeChain({ data: { payment_status: "failed" }, error: null })),
        };
      }
      return { select: vi.fn(() => makeChain({ data: null, error: null })) };
    });
    const deps = makeDeps({ from });

    const result = await applyRefundToPayment(
      deps,
      "payment-id",
      { id: "payer-id", name: "Alice", email: "alice@example.com", status: "active" },
      "2026-02-01T00:00:00Z",
    );

    expect(result).toEqual({ skipped: true });
    expect(deps.logWarning).toHaveBeenCalledWith(
      "Payment payment-id not claimable for refund (status=failed), skipping",
      expect.objectContaining({ action: "applyRefundToPayment.notClaimable" }),
    );
    expect(deps.logInfo).not.toHaveBeenCalled();
  });

  it("throws when used scholarship lookup fails with a database error", async () => {
    const from = vi.fn((table: string) => {
      if (table === "payments") {
        return { update: vi.fn(() => makeChain({ data: [{ id: "payment-id" }], error: null })) };
      }
      if (table === "dues_payments") {
        return {
          update: vi.fn(() => makeChain({ data: [{ user_id: "payer-id", dues_type: "base_dues" }], error: null })),
        };
      }
      if (table === "bike_rentals") {
        return { select: vi.fn(() => makeChain({ data: [], error: null })) };
      }
      if (table === "scholarships") {
        return {
          select: vi.fn(() => makeChain({ data: null, error: { code: "08006", message: "connection failure" } })),
        };
      }
      return { select: vi.fn(() => makeChain({ data: null, error: null })) };
    });

    await expect(
      applyRefundToPayment(
        makeDeps({ from }),
        "payment-id",
        { id: "payer-id", name: "Alice", email: "alice@example.com", status: "active" },
        "2026-02-01T00:00:00Z",
        "txn-1",
        200,
      ),
    ).rejects.toThrow("Failed to lookup used scholarship: connection failure");
  });

  it("alerts admins when a used scholarship reverts after refund", async () => {
    const from = vi.fn((table: string) => {
      if (table === "payments") {
        return { update: vi.fn(() => makeChain({ data: [{ id: "payment-id" }], error: null })) };
      }
      if (table === "dues_payments") {
        return {
          update: vi.fn(() => makeChain({ data: [{ user_id: "payer-id", dues_type: "base_dues" }], error: null })),
        };
      }
      if (table === "bike_rentals") {
        return { select: vi.fn(() => makeChain({ data: [], error: null })) };
      }
      if (table === "scholarships") {
        return {
          select: vi.fn(() =>
            makeChain({ data: { id: "scholarship-id", givebutter_discount_code_id: 123 }, error: null }),
          ),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      return { select: vi.fn(() => makeChain({ data: null, error: null })) };
    });
    const deps = makeDeps({ from });

    await applyRefundToPayment(
      deps,
      "payment-id",
      { id: "payer-id", name: "Alice", email: "alice@example.com", status: "active" },
      "2026-02-01T00:00:00Z",
      "txn-1",
      200,
    );

    expect(deps.logWarning).toHaveBeenCalledWith(
      "Scholarship reverted to assigned after refund — code in Givebutter still inactive",
      expect.objectContaining({
        action: "applyRefundToPayment.scholarshipRevert",
        extra: expect.objectContaining({
          scholarship_id: "scholarship-id",
          gb_code_id: 123,
          payer_id: "payer-id",
        }),
      }),
    );
  });
});
