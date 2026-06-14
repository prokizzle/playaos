import { describe, expect, it } from "vitest";

import { campaignsSchema, transactionResponseSchema } from "./response-schemas";

describe("Givebutter response schemas", () => {
  it("parses campaign list envelopes", () => {
    expect(campaignsSchema.parse({ data: [{ id: "c1", title: "Camp", is_active: true }] })).toEqual({
      data: [{ id: "c1", title: "Camp", is_active: true }],
    });
  });

  it("rejects transaction envelopes without required fields", () => {
    expect(() => transactionResponseSchema.parse({ data: { id: "txn_1" } })).toThrow();
  });
});
