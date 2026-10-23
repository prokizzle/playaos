import { describe, expect, it } from "vitest";

import {
  buildPaymentUpsertInput,
  collectNeedsPaidByBackfillIds,
  collectRecipientIds,
  computeTotalDiscount,
  isDonationOnlyLineItems,
  shouldSkipLineItem,
} from "./givebutter.selectors";

describe("givebutter selectors", () => {
  it("skips fee-like line items", () => {
    expect(shouldSkipLineItem({ type: "fee", subtype: undefined })).toBe(true);
    expect(shouldSkipLineItem({ type: "item", subtype: "processing_fee" })).toBe(true);
    expect(shouldSkipLineItem({ type: "item", subtype: "ticket" })).toBe(false);
  });

  it("builds payment upsert payload", () => {
    expect(
      buildPaymentUpsertInput({
        payerId: "u1",
        transactionId: "t1",
        amount: 123,
        method: "card",
        status: "succeeded",
        createdAt: "2026-01-01",
      }),
    ).toEqual({
      user_id: "u1",
      givebutter_transaction_id: "t1",
      amount: 123,
      payment_method: "card",
      payment_status: "succeeded",
      payment_date: "2026-01-01",
    });
  });

  it("collects unique recipient ids and includes payer", () => {
    expect(collectRecipientIds([{ user_id: "a" }, { user_id: "a" }, { user_id: null }], "b").sort()).toEqual([
      "a",
      "b",
    ]);
  });

  it("computes total discount across line items", () => {
    expect(computeTotalDiscount([{ discount: 10 }, { discount: 2 }, { discount: null }])).toBe(12);
  });

  it("collects backfill ids for non-payer dues rows", () => {
    expect(
      collectNeedsPaidByBackfillIds(
        [
          { id: "1", user_id: "payer" },
          { id: "2", user_id: "other" },
          { id: "3", user_id: null },
        ],
        "payer",
      ),
    ).toEqual(["2"]);
  });

  it("detects donation-only line items with categorizer", () => {
    const categorize = (description: string) => (description.includes("donation") ? "donation" : "dues");
    expect(isDonationOnlyLineItems([{ description: "general donation" }], categorize)).toBe(true);
    expect(
      isDonationOnlyLineItems([{ description: "general donation" }, { description: "dues payment" }], categorize),
    ).toBe(false);
  });
});
