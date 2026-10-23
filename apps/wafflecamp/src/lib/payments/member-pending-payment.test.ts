import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getMemberPendingPayment, NO_PENDING_PAYMENT } from "./member-pending-payment";

interface PendingRow {
  amount: number | string;
  payment_method: string | null;
  payment_date: string | null;
}

/**
 * Build a Supabase-shaped client whose payments query resolves to `result`.
 * Captures the eq() filters so we can assert the query scoping.
 */
const makeClient = (result: { data: PendingRow[] | null; error: { message: string } | null }) => {
  const eqCalls: Array<[string, unknown]> = [];
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn((col: string, val: unknown) => {
      eqCalls.push([col, val]);
      return chain;
    }),
    gte: vi.fn(() => chain),
    order: vi.fn(() => chain),
    returns: vi.fn(() => Promise.resolve(result)),
  };
  const from = vi.fn(() => chain);
  return { client: { from } as never, from, eqCalls };
};

describe("getMemberPendingPayment", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-17T00:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns no-pending when the member has no pending payments", async () => {
    const { client } = makeClient({ data: [], error: null });

    const { data, error } = await getMemberPendingPayment(client, "user-1");

    expect(error).toBeNull();
    expect(data).toEqual(NO_PENDING_PAYMENT);
  });

  it("aggregates pending payments and reports the oldest method + date", async () => {
    const { client, eqCalls } = makeClient({
      data: [
        { amount: "1747.00", payment_method: "ach", payment_date: "2026-06-09T22:58:12.000Z" },
        { amount: "1500.00", payment_method: "ach", payment_date: "2026-06-10T19:21:12.000Z" },
      ],
      error: null,
    });

    const { data, error } = await getMemberPendingPayment(client, "user-1");

    expect(error).toBeNull();
    expect(data).toEqual({
      hasPending: true,
      amount: 3247,
      paymentMethod: "ach",
      oldestPendingAt: "2026-06-09T22:58:12.000Z",
    });
    // Scoped to the payer + pending status.
    expect(eqCalls).toContainEqual(["user_id", "user-1"]);
    expect(eqCalls).toContainEqual(["payment_status", "pending"]);
  });

  it("propagates a query error as no-pending so callers fail safe", async () => {
    const { client } = makeClient({ data: null, error: { message: "boom" } });

    const { data, error } = await getMemberPendingPayment(client, "user-1");

    expect(error).toEqual({ message: "boom" });
    expect(data).toEqual(NO_PENDING_PAYMENT);
  });
});
