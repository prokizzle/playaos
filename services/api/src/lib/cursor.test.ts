import { describe, expect, it } from "vitest";

import { decodeCursor, encodeCursor, paginate } from "./cursor";
import { ValidationError } from "./errors";

describe("cursor", () => {
  it("round-trips an offset through encode/decode", () => {
    for (const offset of [0, 1, 50, 999]) {
      expect(decodeCursor(encodeCursor(offset))).toBe(offset);
    }
  });

  it("treats a missing or empty cursor as offset 0", () => {
    expect(decodeCursor(undefined)).toBe(0);
    expect(decodeCursor("")).toBe(0);
  });

  it("rejects a malformed cursor with a ValidationError", () => {
    expect(() => decodeCursor("not-a-real-cursor")).toThrow(ValidationError);
    // base64url of "x:5" — wrong prefix
    expect(() => decodeCursor(Buffer.from("x:5", "utf8").toString("base64url"))).toThrow(ValidationError);
    // negative / non-integer offsets
    expect(() => decodeCursor(encodeCursor(-1))).toThrow(ValidationError);
  });

  describe("paginate", () => {
    it("returns all rows and a null cursor when there is no next page", () => {
      const rows = [1, 2, 3];
      expect(paginate(rows, 50, 0)).toEqual({ data: [1, 2, 3], nextCursor: null });
    });

    it("trims the +1 row and emits a next cursor when more pages exist", () => {
      // 3 rows fetched with limit=2 -> one extra row signals more
      const result = paginate([1, 2, 3], 2, 0);
      expect(result.data).toEqual([1, 2]);
      expect(result.nextCursor).not.toBeNull();
      expect(decodeCursor(result.nextCursor as string)).toBe(2);
    });

    it("advances the offset by the page limit across pages", () => {
      const result = paginate([1, 2, 3], 2, 10);
      expect(decodeCursor(result.nextCursor as string)).toBe(12);
    });
  });
});
