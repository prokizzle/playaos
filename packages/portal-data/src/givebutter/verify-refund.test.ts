import { ValidationError } from "@playa-os/portal-infra/errors";
import { describe, expect, it, vi } from "vitest";

import {
  type GivebutterRefundableTransaction,
  requireVerifiedGivebutterRefund,
  verifyGivebutterRefund,
} from "./verify-refund";

const makeTransaction = (
  lines: Array<{ refunded?: boolean; refunded_at?: string | null }> | undefined,
): GivebutterRefundableTransaction & { id: string } => ({
  id: "txn-1",
  ...(lines === undefined ? {} : { transactions: lines.map((line, index) => ({ id: `line-${index}`, ...line })) }),
});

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
    const client = { getTransaction: vi.fn().mockResolvedValue(makeTransaction(undefined)) };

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

describe("requireVerifiedGivebutterRefund", () => {
  it("skips verification for a manual payment with no Givebutter id", async () => {
    await expect(requireVerifiedGivebutterRefund(null, null)).resolves.toEqual({ skipped: true });
  });

  it("blocks a linked payment when Givebutter is not connected", async () => {
    await expect(requireVerifiedGivebutterRefund(null, "txn-1")).rejects.toThrow(ValidationError);
  });

  it("blocks when Givebutter shows no refund", async () => {
    const client = { getTransaction: vi.fn().mockResolvedValue(makeTransaction([{ refunded: false }])) };

    await expect(requireVerifiedGivebutterRefund(client, "txn-1")).rejects.toThrow(
      "Givebutter does not show a refund for this payment",
    );
  });

  it("returns Givebutter's refunded_at when verified", async () => {
    const client = {
      getTransaction: vi
        .fn()
        .mockResolvedValue(makeTransaction([{ refunded: true, refunded_at: "2026-04-23T10:00:00Z" }])),
    };

    await expect(requireVerifiedGivebutterRefund(client, "txn-1")).resolves.toEqual({
      skipped: false,
      refundedAt: "2026-04-23T10:00:00Z",
    });
  });
});
