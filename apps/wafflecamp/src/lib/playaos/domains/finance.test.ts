import { ApiClientError, type PlayaOSClient } from "@playaos/api-client";
import { expect, it, vi } from "vitest";

import { ActionError } from "@/lib/errors/errors";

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
it("sends a year-only provider-managed create and returns the event scholarship for a single-event year", async () => {
  // ADR-132: a year that maps to one event resolves to it server-side; the provider path stays supported.
  const create = vi.fn().mockResolvedValue({ id: "scholarship", eventId: "event-1", year: null });
  const client = { scholarships: { create } } as unknown as PlayaOSClient;
  const row = await buildScholarshipsDomain(() => client).create({
    userId: "member",
    promoCode: " camp50 ",
    discountAmount: 50,
    year: 2026,
  });
  expect(create).toHaveBeenCalledWith({
    userId: "member",
    promoCode: "CAMP50",
    discountAmount: 50,
    year: 2026,
    providerManaged: true,
  });
  expect(row).toMatchObject({ eventId: "event-1", year: null });
});
it("surfaces EVENT_REQUIRED on create as a conflict flagged eventRequired", async () => {
  const create = vi
    .fn()
    .mockRejectedValue(new ApiClientError(409, "EVENT_REQUIRED", "Year 2026 matches more than one event"));
  const client = { scholarships: { create } } as unknown as PlayaOSClient;
  const result = buildScholarshipsDomain(() => client).create({ userId: "member", promoCode: "X", discountAmount: 1 });
  await expect(result).rejects.toBeInstanceOf(ActionError);
  await expect(result).rejects.toMatchObject({ code: "CONFLICT", extra: { eventRequired: true } });
});
it("forwards an event scope to the scholarship page and stats reads", async () => {
  const adminPage = vi.fn().mockResolvedValue({
    year: 2026,
    eventId: "event-1",
    scholarships: [],
    availableMembers: [],
    usersWithSucceededPayment: [],
    paymentLookupErrorMessage: null,
    discountsApplied: [],
    stats: { totalAssigned: 0, totalUsed: 0, totalExpired: 0, totalAmount: 0, usedAmount: 0 },
  });
  const stats = vi.fn().mockResolvedValue({});
  const client = { scholarships: { adminPage, stats } } as unknown as PlayaOSClient;
  const domain = buildScholarshipsDomain(() => client);
  expect((await domain.page({ eventId: "event-1" })).eventId).toBe("event-1");
  await domain.stats({ year: 2026 });
  expect(adminPage).toHaveBeenCalledWith({ eventId: "event-1" });
  expect(stats).toHaveBeenCalledWith({ year: 2026 });
});
