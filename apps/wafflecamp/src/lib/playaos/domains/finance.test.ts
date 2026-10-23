import type { PlayaOSClient } from "@playaos/api-client";
import { expect, it, vi } from "vitest";

import { buildFinanceDomain } from "./finance";
import { buildScholarshipsDomain } from "./scholarships";

it("forwards finance writes without browser-supplied admin identity", async () => {
  const adminOperation = vi.fn().mockResolvedValue({ success: true });
  const client = { payments: { adminOperation } } as unknown as PlayaOSClient;
  await buildFinanceDomain(() => client).operate({
    action: "assign_fee",
    memberId: "member",
    feeTierId: "tier",
    feeType: "base",
  });
  expect(adminOperation).toHaveBeenCalledWith({
    action: "assign_fee",
    memberId: "member",
    feeTierId: "tier",
    feeType: "base",
  });
});
it("normalizes provider IDs and amounts for the existing refund panel", async () => {
  const unmatchedRefunds = vi
    .fn()
    .mockResolvedValue([
      { id: "refund", amount: "50.25", givebutterRefundId: "123", refundedAt: "date", method: "card", reason: null },
    ]);
  const client = { payments: { unmatchedRefunds } } as unknown as PlayaOSClient;
  expect(await buildFinanceDomain(() => client).unmatchedRefunds()).toEqual([
    { id: "refund", amount: 50.25, givebutter_refund_id: 123, refunded_at: "date", method: "card", reason: null },
  ]);
});
it("requires provider redemption verification when marking scholarships used", async () => {
  const updateStatus = vi.fn().mockResolvedValue({ id: "scholarship" });
  const client = { scholarships: { updateStatus } } as unknown as PlayaOSClient;
  await buildScholarshipsDomain(() => client).updateStatus("scholarship", "used");
  expect(updateStatus).toHaveBeenCalledWith("scholarship", "used", { verifyProvider: true, providerManaged: true });
});
it("maps scholarship page fields and retains a degraded payment warning", async () => {
  const adminPage = vi.fn().mockResolvedValue({
    year: 2027,
    scholarships: [],
    availableMembers: [{ id: "member", name: null, email: null }],
    usersWithSucceededPayment: ["member"],
    paymentLookupErrorMessage: "Cannot verify payments",
    discountsApplied: [],
    stats: { totalAssigned: 0, totalUsed: 0, totalExpired: 0, totalAmount: 0, usedAmount: 0 },
  });
  const client = { scholarships: { adminPage } } as unknown as PlayaOSClient;
  const page = await buildScholarshipsDomain(() => client).page();
  expect(page.availableMembers[0].email).toBe("");
  expect(page.usersWithSucceededPayment.has("member")).toBe(true);
  expect(page.paymentLookupErrorMessage).toBe("Cannot verify payments");
});
