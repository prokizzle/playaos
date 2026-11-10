import { bikeRentals, duesPayments, memberAddOns, payments, scholarships } from "@playa-os/db/schema";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, describe, expect, it, vi } from "vitest";

const locks = vi.hoisted(() => ({ log: [] as string[] }));
vi.mock("../../participation/org-lock", () => ({
  lockOrgKeyShare: async (_tx: unknown, orgId: string) => {
    locks.log.push(`org ${orgId}`);
  },
}));

import { applyRefund } from "./apply-refund";

const dialect = new PgDialect();

interface PaymentFixture {
  id: string;
  paymentStatus: string;
}

interface DuesLine {
  userId: string | null;
  eventId: string | null;
  year: number | null;
}

interface UpdateCall {
  table: unknown;
  values: Record<string, unknown>;
  params: unknown[];
  sql: string;
}

function render(where: unknown) {
  return dialect.sqlToQuery(where as never);
}

/** A transaction whose selects answer from the payment row and its dues lines, in that order. */
function createDbMock(payment: PaymentFixture | undefined, lines: DuesLine[] = []) {
  const updates: UpdateCall[] = [];
  const selects: { table: unknown; lock?: string; params: unknown[]; ordered: boolean }[] = [];
  const select = vi.fn(() => {
    const entry: (typeof selects)[number] = { table: undefined, params: [], ordered: false };
    selects.push(entry);
    const rows = () => (entry.table === payments ? (payment ? [payment] : []) : lines);
    const chain = {
      from: (table: unknown) => {
        entry.table = table;
        return chain;
      },
      where: (where: unknown) => {
        entry.params = render(where).params;
        return chain;
      },
      limit: () => chain,
      orderBy: () => {
        entry.ordered = true;
        return chain;
      },
      for: (lock: string) => {
        entry.lock = lock;
        locks.log.push(`${entry.table === payments ? "payment" : "dues"} ${lock}`);
        return Promise.resolve(rows());
      },
    };
    return chain;
  });
  const tx = {
    select,
    update: vi.fn((table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: (where: unknown) => {
          updates.push({ table, values, ...render(where) });
          return Promise.resolve();
        },
      }),
    })),
  };
  const db = { transaction: vi.fn(async (callback: (txArg: typeof tx) => Promise<unknown>) => callback(tx)) };
  return { db: db as never, updates, selects };
}

const SUCCEEDED = { id: "payment-1", paymentStatus: "succeeded" };

describe("applyRefund", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    locks.log.length = 0;
  });

  it("locks the org, then the payment, then its dues lines in id order", async () => {
    const { db, selects } = createDbMock(SUCCEEDED, [{ userId: "member", eventId: null, year: 2027 }]);

    await applyRefund({ db }, "txn-1", "org-1");

    expect(locks.log).toEqual(["org org-1", "payment update", "dues update"]);
    expect(selects[0]?.params).toEqual(["txn-1", "org-1"]);
    // Newest payment first, as the refund RPC picks it.
    expect(selects[0]?.ordered).toBe(true);
    expect(selects[1]?.ordered).toBe(true);
  });

  it("reverses each linked payment artifact within the org", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-02T03:04:05.000Z"));
    const { db, updates } = createDbMock(SUCCEEDED, [{ userId: "recipient", eventId: null, year: 2025 }]);

    await expect(applyRefund({ db }, "txn-1", "org-1")).resolves.toEqual({ success: true, paymentId: "payment-1" });

    // Add-ons are reversed FIRST (before the already-refunded short-circuit); the rest follow.
    expect(updates.map((call) => call.table)).toEqual([
      memberAddOns,
      payments,
      duesPayments,
      bikeRentals,
      scholarships,
    ]);
    const byTable = (table: unknown) => updates.find((call) => call.table === table);
    expect(byTable(payments)?.values).toEqual({ paymentStatus: "refunded", refundedAt: "2026-01-02T03:04:05.000Z" });
    expect(byTable(duesPayments)?.values).toEqual({ refunded: true });
    expect(byTable(bikeRentals)?.values).toEqual({ status: "cancelled" });
    expect(byTable(memberAddOns)?.values).toEqual({
      status: "refunded",
      refundedAt: "2026-01-02T03:04:05.000Z",
      updatedAt: "2026-01-02T03:04:05.000Z",
    });
    expect(byTable(scholarships)?.values).toEqual({ status: "assigned", usedAt: null });
    // The annual line's recipient and year, not the payer or the payment date.
    expect(byTable(scholarships)?.params).toEqual(["org-1", "used", "recipient", 2025]);
    for (const call of updates) expect(call.params).toContain("org-1");
  });

  it("resets the event's scholarship for an event line, never a same-year sibling's (playa-0i3qp.11.4.6)", async () => {
    const { db, updates } = createDbMock(SUCCEEDED, [{ userId: "member", eventId: "event-1", year: 2027 }]);

    await applyRefund({ db }, "txn-1", "org-1");

    const reset = updates.find((call) => call.table === scholarships);
    expect(reset?.params).toEqual(["org-1", "used", "member", "event-1"]);
    expect(reset?.sql).toContain('"scholarships"."event_id" = ');
  });

  it("resets no scholarship when the payment has no dues lines to name one", async () => {
    const { db, updates } = createDbMock(SUCCEEDED, []);

    await expect(applyRefund({ db }, "txn-1", "org-1")).resolves.toEqual({ success: true, paymentId: "payment-1" });

    expect(updates.map((call) => call.table)).toEqual([memberAddOns, payments, duesPayments, bikeRentals]);
  });

  it("does not mutate any records when the org-scoped payment lookup misses", async () => {
    const { db, updates } = createDbMock(undefined);

    await expect(applyRefund({ db }, "txn-1", "org-1")).resolves.toEqual({
      success: false,
      error: "Payment not found for transaction",
    });
    expect(updates).toHaveLength(0);
  });

  it("still reverses add-ons but short-circuits the other reversals on redelivery", async () => {
    const { db, updates, selects } = createDbMock({ id: "payment-1", paymentStatus: "refunded" }, [
      { userId: "member", eventId: null, year: 2027 },
    ]);

    await expect(applyRefund({ db }, "txn-1", "org-1")).resolves.toEqual({ success: true, paymentId: "payment-1" });

    // Add-on reversal runs before the already-refunded short-circuit so a replay (or a refund
    // that predated add-on reversal) converges; payment/dues/bike/scholarship are skipped.
    expect(updates.map((call) => call.table)).toEqual([memberAddOns]);
    expect(selects.map((entry) => entry.table)).toEqual([payments]);
  });

  it("hides internal error details from the caller", async () => {
    const { db } = createDbMock(SUCCEEDED);
    vi.mocked((db as unknown as { transaction: ReturnType<typeof vi.fn> }).transaction).mockRejectedValueOnce(
      new Error("duplicate key value violates unique constraint"),
    );

    await expect(applyRefund({ db }, "txn-1", "org-1")).resolves.toEqual({
      success: false,
      error: "Refund processing failed",
    });
  });
});
