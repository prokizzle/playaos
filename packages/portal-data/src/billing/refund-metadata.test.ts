import { describe, expect, it } from "vitest";

import { parseRefundMetadata } from "./refund-metadata";

describe("parseRefundMetadata", () => {
  it("returns null for non-record webhook payloads", () => {
    expect(parseRefundMetadata(null)).toBeNull();
    expect(parseRefundMetadata("refund")).toBeNull();
  });

  it("extracts supported refund metadata fields", () => {
    expect(
      parseRefundMetadata({
        refund: true,
        original_payment_id: "payment-1",
        member_id: "member-1",
        reason: "duplicate",
        notes: "manual",
      }),
    ).toEqual({
      refund: true,
      void: false,
      manual: false,
      original_payment_id: "payment-1",
      member_id: "member-1",
      reason: "duplicate",
      notes: "manual",
    });
  });

  it("reads the void and manual flags a void of a manual payment carries (playa-0i3qp.11.78)", () => {
    expect(parseRefundMetadata({ manual: true, void: true, original_payment_id: "payment-1" })).toMatchObject({
      refund: false,
      void: true,
      manual: true,
      original_payment_id: "payment-1",
    });
  });
});
