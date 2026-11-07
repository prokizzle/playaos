import { describe, expect, it } from "vitest";

import { sortBySizeRank } from "./shirt-size-rank";

describe("sortBySizeRank", () => {
  it("orders sizes XS..3XL, then anything else, without mutating the input", () => {
    const rows = [{ size: "Not specified" }, { size: "2XL" }, { size: "L" }, { size: null }, { size: "XS" }];
    expect(sortBySizeRank(rows).map((r) => r.size)).toEqual(["XS", "L", "2XL", null, "Not specified"]);
    expect(rows[0]?.size).toBe("Not specified");
  });
});
