import { describe, expect, it } from "vitest";

import type { GivebutterPayload } from "@/lib/webhooks/givebutter";

import { buildPaymentUrl, extractProfileId } from "./givebutter";

describe("buildPaymentUrl", () => {
  it("appends utm_source and playaos_member to a bare URL", () => {
    const result = buildPaymentUrl("https://givebutter.com/c/abc", "prof-1");
    const params = new URL(result).searchParams;
    expect(params.get("utm_source")).toBe("playaos");
    expect(params.get("playaos_member")).toBe("prof-1");
  });

  it("preserves pre-existing query params", () => {
    const result = buildPaymentUrl("https://givebutter.com/c/abc?ref=email", "prof-1");
    const params = new URL(result).searchParams;
    expect(params.get("ref")).toBe("email");
    expect(params.get("utm_source")).toBe("playaos");
    expect(params.get("playaos_member")).toBe("prof-1");
  });
});

const VALID_UUID = "11111111-2222-3333-4444-555555555555";

describe("extractProfileId", () => {
  it("returns playaos_member when it is a valid UUID", () => {
    const payload = {
      event: "transaction.succeeded",
      data: {
        id: "t1",
        amount: 100,
        email: "a@b.com",
        first_name: "A",
        last_name: "B",
        payment_method: "card",
        status: "succeeded",
        created_at: "2026-01-01",
        custom_fields: { playaos_member: VALID_UUID },
      },
    } satisfies GivebutterPayload;
    expect(extractProfileId(payload)).toBe(VALID_UUID);
  });

  it("returns null when custom_fields is absent", () => {
    const payload = {
      event: "transaction.succeeded",
      data: {
        id: "t1",
        amount: 100,
        email: "a@b.com",
        first_name: "A",
        last_name: "B",
        payment_method: "card",
        status: "succeeded",
        created_at: "2026-01-01",
      },
    } satisfies GivebutterPayload;
    expect(extractProfileId(payload)).toBeNull();
  });

  it("returns null when playaos_member key is absent from custom_fields", () => {
    const payload = {
      event: "transaction.succeeded",
      data: {
        id: "t1",
        amount: 100,
        email: "a@b.com",
        first_name: "A",
        last_name: "B",
        payment_method: "card",
        status: "succeeded",
        created_at: "2026-01-01",
        custom_fields: { rental_id: "r1" },
      },
    } satisfies GivebutterPayload;
    expect(extractProfileId(payload)).toBeNull();
  });

  it("returns null for non-UUID playaos_member (guards DB writes)", () => {
    const payload = {
      event: "transaction.succeeded",
      data: {
        id: "t1",
        amount: 100,
        email: "a@b.com",
        first_name: "A",
        last_name: "B",
        payment_method: "card",
        status: "succeeded",
        created_at: "2026-01-01",
        custom_fields: { playaos_member: "not-a-uuid" },
      },
    } satisfies GivebutterPayload;
    expect(extractProfileId(payload)).toBeNull();
  });

  it("returns null for empty playaos_member", () => {
    const payload = {
      event: "transaction.succeeded",
      data: {
        id: "t1",
        amount: 100,
        email: "a@b.com",
        first_name: "A",
        last_name: "B",
        payment_method: "card",
        status: "succeeded",
        created_at: "2026-01-01",
        custom_fields: { playaos_member: "" },
      },
    } satisfies GivebutterPayload;
    expect(extractProfileId(payload)).toBeNull();
  });
});
