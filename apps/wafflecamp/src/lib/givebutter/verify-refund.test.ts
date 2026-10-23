import { describe, expect, it, vi } from "vitest";

import type { GbTransaction } from "./schemas";
import { verifyGivebutterRefund } from "./verify-refund";

const makeTransaction = (lines: Array<{ refunded?: boolean; refunded_at?: string | null }>): GbTransaction =>
  ({
    id: "txn-1",
    status: "succeeded",
    amount: 1500,
    email: "member@example.com",
    first_name: "Test",
    last_name: "Member",
    payment_method: "card",
    created_at: "2026-04-01T00:00:00Z",
    transactions: lines.map((line, index) => ({
      id: `line-${index}`,
      amount: 1500,
      line_items: [],
      ...line,
    })),
  }) as unknown as GbTransaction;

describe("verifyGivebutterRefund", () => {
  it("verifies a refund and returns Givebutter's refunded_at", async () => {
    const client = {
      getTransaction: vi
        .fn()
        .mockResolvedValue(makeTransaction([{ refunded: true, refunded_at: "2026-04-23T10:00:00Z" }])),
    };

    await expect(verifyGivebutterRefund(client, "txn-1")).resolves.toEqual({
      verified: true,
      refundedAt: "2026-04-23T10:00:00Z",
    });
    expect(client.getTransaction).toHaveBeenCalledWith("txn-1");
  });

  it("verifies a refund that carries no timestamp", async () => {
    const client = { getTransaction: vi.fn().mockResolvedValue(makeTransaction([{ refunded: true }])) };

    await expect(verifyGivebutterRefund(client, "txn-1")).resolves.toEqual({ verified: true, refundedAt: null });
  });

  it("reports an unrefunded transaction — the WAFW-435 case", async () => {
    // Givebutter shows the transaction captured and NOT refunded.
    const client = { getTransaction: vi.fn().mockResolvedValue(makeTransaction([{ refunded: false }])) };

    await expect(verifyGivebutterRefund(client, "txn-1")).resolves.toEqual({
      verified: false,
      reason: "not_refunded_in_givebutter",
    });
  });

  it("treats an empty line-item array as evidence of no refund", async () => {
    const client = { getTransaction: vi.fn().mockResolvedValue(makeTransaction([])) };

    await expect(verifyGivebutterRefund(client, "txn-1")).resolves.toEqual({
      verified: false,
      reason: "not_refunded_in_givebutter",
    });
  });

  it("distinguishes a response with no line items from a confirmed non-refund", async () => {
    // `transactions` is optional. Blocking is still right — we can't confirm —
    // but the operator must not be told Givebutter says it was never refunded.
    const client = {
      getTransaction: vi.fn().mockResolvedValue({
        id: "txn-1",
        status: "succeeded",
        amount: 1500,
        email: "member@example.com",
        first_name: "Test",
        last_name: "Member",
        payment_method: "card",
        created_at: "2026-04-01T00:00:00Z",
      }),
    };

    await expect(verifyGivebutterRefund(client, "txn-1")).resolves.toEqual({
      verified: false,
      reason: "no_line_items_in_response",
    });
  });

  it("propagates a lookup failure instead of assuming the refund applied", async () => {
    const client = { getTransaction: vi.fn().mockRejectedValue(new Error("Givebutter unavailable")) };

    await expect(verifyGivebutterRefund(client, "txn-1")).rejects.toThrow("Givebutter unavailable");
  });
});
