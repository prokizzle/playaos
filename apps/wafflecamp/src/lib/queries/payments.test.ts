import { describe, expect, it, vi } from "vitest";

import {
  FEE_ASSIGNMENT_FIELDS,
  getFeeAssignment,
  getPaymentById,
  getUserPaymentStatus,
  listFeeAssignments,
  listPayments,
  PAYMENT_FIELDS,
  queryUserPaymentsForTotals,
} from "./payments";

function createQuery() {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    single: vi.fn(() => query),
  };
  const supabase = {
    from: vi.fn(() => query),
  };
  return { supabase, query };
}

describe("payment query helpers", () => {
  it("fetches a payment by id", () => {
    const { supabase, query } = createQuery();

    expect(getPaymentById(supabase as never, "payment-1")).toBe(query);

    expect(supabase.from).toHaveBeenCalledWith("payments");
    expect(query.select).toHaveBeenCalledWith(PAYMENT_FIELDS.summary);
    expect(query.eq).toHaveBeenCalledWith("id", "payment-1");
    expect(query.single).toHaveBeenCalled();
  });

  it("lists payments with user and payment method filters", () => {
    const { supabase, query } = createQuery();

    listPayments(supabase as never, { userId: "user-1", paymentMethod: "stripe" });

    expect(query.select).toHaveBeenCalledWith(PAYMENT_FIELDS.summary);
    expect(query.eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(query.eq).toHaveBeenCalledWith("payment_method", "stripe");
  });

  it("adds the dues payment join when filtering payments by year", () => {
    const { supabase, query } = createQuery();

    listPayments(supabase as never, { year: 2026 }, "id, amount");

    expect(query.select).toHaveBeenCalledWith(
      "id, amount, dues_payments!payment_line_items_payment_id_fkey!inner(year)",
    );
    expect(query.eq).toHaveBeenCalledWith("dues_payments.year", 2026);
  });

  it("normalizes existing and aliased dues payment embeds for year filters", () => {
    const plain = createQuery();
    listPayments(plain.supabase as never, { year: 2026 }, "id, dues_payments(total)");
    expect(plain.query.select).toHaveBeenCalledWith(
      "id, dues_payments!payment_line_items_payment_id_fkey!inner(total)",
    );
    expect(plain.query.eq).toHaveBeenCalledWith("dues_payments.year", 2026);

    const aliased = createQuery();
    listPayments(aliased.supabase as never, { year: 2026 }, "id, lines:dues_payments(total)");
    expect(aliased.query.select).toHaveBeenCalledWith(
      "id, lines:dues_payments!payment_line_items_payment_id_fkey!inner(total)",
    );
    expect(aliased.query.eq).toHaveBeenCalledWith("lines.year", 2026);
  });

  it("queries user payment totals differently for year-scoped and all-time totals", () => {
    const allTime = createQuery();
    queryUserPaymentsForTotals(allTime.supabase as never, "user-1");
    expect(allTime.query.select).toHaveBeenCalledWith("amount");
    expect(allTime.query.eq).toHaveBeenCalledWith("user_id", "user-1");

    const yearly = createQuery();
    queryUserPaymentsForTotals(yearly.supabase as never, "user-1", 2026);
    expect(yearly.query.select).toHaveBeenCalledWith(
      "dues_payments!payment_line_items_payment_id_fkey!inner(total, year)",
    );
    expect(yearly.query.eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(yearly.query.eq).toHaveBeenCalledWith("dues_payments.year", 2026);
  });

  it("gets and lists fee assignments with filters", () => {
    const get = createQuery();
    getFeeAssignment(get.supabase as never, "user-1", 2026);
    expect(get.supabase.from).toHaveBeenCalledWith("fee_assignments");
    expect(get.query.select).toHaveBeenCalledWith(FEE_ASSIGNMENT_FIELDS.withTier);
    expect(get.query.eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(get.query.eq).toHaveBeenCalledWith("year", 2026);
    expect(get.query.single).toHaveBeenCalled();

    const list = createQuery();
    listFeeAssignments(list.supabase as never, { userId: "user-1", year: 2026, feeTierId: "tier-1" });
    expect(list.query.eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(list.query.eq).toHaveBeenCalledWith("year", 2026);
    expect(list.query.eq).toHaveBeenCalledWith("fee_tier_id", "tier-1");
  });

  it("gets user payment status with optional filters", () => {
    const { supabase, query } = createQuery();

    getUserPaymentStatus(supabase as never, "user-1", 2026);

    expect(supabase.from).toHaveBeenCalledWith("user_payment_status");
    expect(query.select).toHaveBeenCalledWith("*");
    expect(query.eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(query.eq).toHaveBeenCalledWith("year", 2026);
  });
});
