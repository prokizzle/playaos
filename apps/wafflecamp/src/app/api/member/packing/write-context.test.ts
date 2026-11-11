import { describe, expect, it } from "vitest";

import { packingWriteContext, packingWriteContextSchema, rejectPackingContext } from "./write-context";

const expected = packingWriteContext("member-1", "legacy", 2026);

describe("packing write context", () => {
  it("keeps old unbound payloads supported", () => {
    expect(rejectPackingContext(undefined, expected)).toBeNull();
  });
  it("accepts only a matching complete context", () => {
    expect(rejectPackingContext(expected, expected)).toBeNull();
    for (const changed of [{ profileId: "other" }, { backend: "playaos" as const }, { year: 2025 }]) {
      expect(rejectPackingContext({ ...expected, ...changed }, expected)?.status).toBe(409);
    }
  });
  it("rejects unsupported versions and incomplete binding", () => {
    expect(packingWriteContextSchema.safeParse({ ...expected, writeVersion: 2 }).success).toBe(false);
    expect(packingWriteContextSchema.safeParse({ profileId: "member-1" }).success).toBe(false);
  });

  describe("event binding (ADR-132, playa-0i3qp.11.4.7)", () => {
    const EVENT = "11111111-1111-4111-8111-111111111111";
    const OTHER = "22222222-2222-4222-8222-222222222222";
    const bound = packingWriteContext("member-1", "playaos", 2026, EVENT);
    const annual = packingWriteContext("member-1", "playaos", 2026);

    it("adds eventId only when given, so an annual context is unchanged", () => {
      expect(bound).toEqual({ ...annual, eventId: EVENT });
      expect(annual).not.toHaveProperty("eventId");
    });
    it("refuses a context read for a different event, or for none, with 409", () => {
      expect(rejectPackingContext(bound, bound)).toBeNull();
      expect(rejectPackingContext({ ...bound, eventId: OTHER }, bound)?.status).toBe(409);
      expect(rejectPackingContext(annual, bound)?.status).toBe(409);
      expect(rejectPackingContext(bound, annual)?.status).toBe(409);
    });
    it("refuses any eventId under the legacy backend with 400", async () => {
      const response = rejectPackingContext({ ...expected, eventId: EVENT }, expected);
      expect(response?.status).toBe(400);
      expect((await response?.json())?.error).toMatch(/send no eventId/);
    });
    it("rejects a malformed eventId", () => {
      expect(packingWriteContextSchema.safeParse({ ...annual, eventId: "not-a-uuid" }).success).toBe(false);
    });
  });
});
