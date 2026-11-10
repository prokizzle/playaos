import { describe, expect, it, vi } from "vitest";

const schemaMock = vi.hoisted(() => ({
  payments: {
    id: "payments.id",
    amount: "payments.amount",
    rawWebhookData: "payments.rawWebhookData",
    paymentStatus: "payments.paymentStatus",
  },
}));

const drizzleMock = vi.hoisted(() => ({
  eq: vi.fn((left: unknown, right: unknown) => ({ type: "eq", left, right })),
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({
    type: "sql",
    text: strings.join("?"),
    values,
  })),
}));

vi.mock("@playa-os/db/schema", () => schemaMock);
vi.mock("drizzle-orm", () => drizzleMock);

import { lockGivebutterTransaction, lockPaymentRow } from "./transaction-lock";

describe("lockGivebutterTransaction", () => {
  it("acquires a transaction-scoped advisory lock keyed on the Givebutter transaction id", async () => {
    const execute = vi.fn((_query: unknown) => Promise.resolve([]));
    const tx = { execute };

    await lockGivebutterTransaction(tx as never, "txn_abc123");

    expect(execute).toHaveBeenCalledTimes(1);
    const [sqlArg] = execute.mock.calls[0] ?? [];
    expect(sqlArg).toMatchObject({
      type: "sql",
      values: ["givebutter-transaction:txn_abc123"],
    });
  });
});

describe("lockPaymentRow", () => {
  it("selects the payment status with FOR UPDATE", async () => {
    const forUpdate = vi.fn(() => Promise.resolve([{ paymentStatus: "succeeded" }]));
    const where = vi.fn(() => ({ for: forUpdate }));
    const from = vi.fn(() => ({ where }));
    const select = vi.fn(() => ({ from }));
    const tx = { select };

    await expect(lockPaymentRow(tx as never, "pay-1")).resolves.toEqual({ paymentStatus: "succeeded" });

    // id, amount and raw data feed the reversal check that follows the lock (playa-0i3qp.11.69).
    expect(select).toHaveBeenCalledWith({
      id: schemaMock.payments.id,
      amount: schemaMock.payments.amount,
      rawWebhookData: schemaMock.payments.rawWebhookData,
      paymentStatus: schemaMock.payments.paymentStatus,
    });
    expect(from).toHaveBeenCalledWith(schemaMock.payments);
    expect(where).toHaveBeenCalledWith(drizzleMock.eq(schemaMock.payments.id, "pay-1"));
    expect(forUpdate).toHaveBeenCalledWith("update");
  });

  it("returns undefined when the payment row is missing", async () => {
    const tx = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            for: vi.fn(() => Promise.resolve([])),
          })),
        })),
      })),
    };

    await expect(lockPaymentRow(tx as never, "missing")).resolves.toBeUndefined();
  });
});
