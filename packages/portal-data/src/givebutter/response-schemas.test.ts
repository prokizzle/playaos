import { describe, expect, it } from "vitest";

import { campaignsSchema, transactionResponseSchema } from "./response-schemas";

describe("Givebutter response schemas", () => {
  it("parses campaign list envelopes", () => {
    expect(campaignsSchema.parse({ data: [{ id: "c1", title: "Camp", is_active: true }] })).toEqual({
      data: [{ id: "c1", title: "Camp", is_active: true }],
    });
  });

  it("keeps refunded line items on a transaction resource", () => {
    expect(
      transactionResponseSchema.parse({
        data: {
          id: "txn_1",
          amount: 1500,
          status: "succeeded",
          created_at: "2026-04-01T00:00:00Z",
          transactions: [{ id: "line-0", amount: 1500, refunded: true, refunded_at: "2026-04-23T10:00:00Z" }],
        },
      }),
    ).toEqual({
      data: {
        id: "txn_1",
        amount: 1500,
        status: "succeeded",
        created_at: "2026-04-01T00:00:00Z",
        transactions: [{ id: "line-0", amount: 1500, refunded: true, refunded_at: "2026-04-23T10:00:00Z" }],
      },
    });
  });
});
