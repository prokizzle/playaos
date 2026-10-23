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
});
