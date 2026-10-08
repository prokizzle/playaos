import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ find: vi.fn(), values: vi.fn(), conflict: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { payments: { findFirst: m.find } }, insert: () => ({ values: m.values }) },
}));
const { linkInboxRefundsToPayment, storeVerifiedRefundEvent } = await import("./refund-inbox");
beforeEach(() => {
  vi.resetAllMocks();
  m.values.mockReturnValue({ onConflictDoUpdate: m.conflict });
  m.find.mockResolvedValue(undefined);
});
it("preserves an unmatched verified refund and its tenant idempotency key", async () => {
  const payload = {
    event: "refund.created",
    data: { id: 42, transaction_id: 99, amount: 50, status: "succeeded", created_at: "2027-08-01 10:00:00" },
  };
  await storeVerifiedRefundEvent("org", payload);
  expect(m.values).toHaveBeenCalledWith(
    expect.objectContaining({
      orgId: "org",
      givebutterRefundId: "42",
      givebutterTransactionId: "99",
      paymentId: null,
      refundedAt: "2027-08-01T10:00:00Z",
      rawPayload: payload,
    }),
  );
  expect(new PgDialect().sqlToQuery(m.find.mock.calls[0][0].where).params).toEqual(
    expect.arrayContaining(["org", "99"]),
  );
  expect(m.conflict).toHaveBeenCalledOnce();
  // A redelivery fills a still-empty payment link but never overwrites an existing one.
  const set = m.conflict.mock.calls[0][0].set.paymentId;
  expect(new PgDialect().sqlToQuery(set).sql).toContain("coalesce");
});
it("links early-arriving inbox refunds once their payment is recorded", async () => {
  const where = vi.fn().mockResolvedValue(undefined);
  const setFn = vi.fn().mockReturnValue({ where });
  const tx = { update: vi.fn().mockReturnValue({ set: setFn }) };
  await linkInboxRefundsToPayment(tx as never, "org", "99", "pay-1");
  expect(setFn).toHaveBeenCalledWith({ paymentId: "pay-1" });
  const query = new PgDialect().sqlToQuery(where.mock.calls[0][0]);
  expect(query.params).toEqual(["org", "99"]);
  expect(query.sql).toContain('"payment_id" is null');
});
it("does not invent inbox records from incomplete legacy transaction-only payloads", async () => {
  await expect(
    storeVerifiedRefundEvent("org", { event: "refund.created", data: { transaction_id: "txn" } }),
  ).resolves.toEqual({ stored: false });
  expect(m.values).not.toHaveBeenCalled();
});
