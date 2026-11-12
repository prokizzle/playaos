// @vitest-environment node
import { describe, expect, it } from "vitest";

import { afterKeyFilter, exactKey, expressibleKey, keyIdentity } from "./migration-source-keyset";

const decode = (filter: string | null) => (filter === null ? null : decodeURIComponent(filter.slice("or=".length)));

describe("afterKeyFilter", () => {
  it("selects keys after a single-column key", () => {
    expect(decode(afterKeyFilter(["id"], { id: "a1" }))).toBe('(id.gt."a1")');
  });

  it("writes a composite key as a row-value comparison", () => {
    expect(decode(afterKeyFilter(["a", "b", "c"], { a: "x", b: 2, c: true }))).toBe(
      '(a.gt."x",and(a.eq."x",b.gt."2"),and(a.eq."x",b.eq."2",c.gt."true"))',
    );
  });

  it("escapes quotes and backslashes, and carries reserved characters inside quotes", () => {
    expect(decode(afterKeyFilter(["id"], { id: 'a"b\\c,(d).e:f' }))).toBe('(id.gt."a\\"b\\\\c,(d).e:f")');
  });

  it.each([
    ["a null value", null],
    ["a missing value", undefined],
    ["an object", { x: 1 }],
    ["an int8 past 2^53", 2 ** 53 + 2],
    ["a fraction", 1.5],
  ])("refuses %s", (_label, value) => {
    expect(afterKeyFilter(["id"], { id: value })).toBeNull();
  });
});

describe("expressibleKey", () => {
  it("accepts plain identifiers and refuses an empty or quoted-only key", () => {
    expect(expressibleKey(["member_id", "year"])).toBe(true);
    expect(expressibleKey([])).toBe(false);
    expect(expressibleKey(["Member ID"])).toBe(false);
  });
});

describe("keyIdentity", () => {
  it("distinguishes composite keys by every column", () => {
    expect(keyIdentity(["a", "b"], { a: "1", b: "2" })).not.toBe(keyIdentity(["a", "b"], { a: "12", b: "" }));
  });
});

describe("exactKey", () => {
  it("accepts strings, safe integers and booleans", () => {
    expect(exactKey(["a", "b", "c"], { a: "x", b: 2 ** 53 - 1, c: true })).toBe(true);
  });

  it("refuses a key column JSON could not carry exactly", () => {
    expect(exactKey(["a", "b"], { a: "x", b: 2 ** 53 + 2 })).toBe(false);
    expect(exactKey(["a"], { a: null })).toBe(false);
    expect(exactKey(["a"], {})).toBe(false);
  });
});
