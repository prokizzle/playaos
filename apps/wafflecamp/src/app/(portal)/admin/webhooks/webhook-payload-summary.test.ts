import { describe, expect, it } from "vitest";

import { webhookPayloadSummary } from "./webhook-payload-summary";

describe("webhookPayloadSummary", () => {
  it("extracts payer fields from a Givebutter transaction.succeeded payload", () => {
    const result = webhookPayloadSummary("givebutter", {
      data: {
        first_name: "Theo",
        last_name: "Sadowski",
        email: "payer.jsmith@example.com",
        phone: "+18185550147",
        amount: 200,
      },
    });
    expect(result).toEqual({
      payerName: "Theo Sadowski",
      payerEmail: "payer.jsmith@example.com",
      payerPhone: "+18185550147",
      amount: 200,
    });
  });

  it("extracts payer fields from a Resend inbound payload", () => {
    const result = webhookPayloadSummary("resend", {
      data: {
        from: "theo@example.com",
        to: ["camp@wafflecamp.com"],
      },
    });
    expect(result).toEqual({
      payerName: null,
      payerEmail: "theo@example.com",
      payerPhone: null,
      amount: null,
    });
  });

  it("returns all-null fields for unknown provider", () => {
    const result = webhookPayloadSummary("stripe", { foo: "bar" });
    expect(result).toEqual({
      payerName: null,
      payerEmail: null,
      payerPhone: null,
      amount: null,
    });
  });

  it("returns all-null fields when payload is malformed", () => {
    expect(webhookPayloadSummary("givebutter", null)).toEqual({
      payerName: null,
      payerEmail: null,
      payerPhone: null,
      amount: null,
    });
    expect(webhookPayloadSummary("givebutter", "not an object")).toEqual({
      payerName: null,
      payerEmail: null,
      payerPhone: null,
      amount: null,
    });
  });

  it("falls back gracefully when Givebutter payload is missing last_name", () => {
    const result = webhookPayloadSummary("givebutter", {
      data: { first_name: "Theo", email: "x@y.com" },
    });
    expect(result.payerName).toBe("Theo");
    expect(result.payerEmail).toBe("x@y.com");
  });
});
