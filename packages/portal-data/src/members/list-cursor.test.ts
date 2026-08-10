import { describe, expect, it } from "vitest";

import { decodeMemberCursor, encodeMemberCursor } from "./list-cursor";

describe("member list cursor (PLA-347)", () => {
  it("round-trips", () => {
    const c = { createdAt: "2026-08-01T00:00:00.000Z", id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" };
    expect(decodeMemberCursor(encodeMemberCursor(c))).toEqual(c);
  });

  it("returns null for garbage", () => {
    expect(decodeMemberCursor("!!!")).toBeNull();
    expect(decodeMemberCursor(null)).toBeNull();
  });
});
