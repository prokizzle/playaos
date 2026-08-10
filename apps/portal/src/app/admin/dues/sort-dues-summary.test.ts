import { describe, expect, it } from "vitest";

import { sortDuesSummaryRows } from "./sort-dues-summary";

describe("sortDuesSummaryRows", () => {
  it("orders base tiers, then RV, then donations, then other", () => {
    const rows = [
      { duesType: "donation" },
      { duesType: "rv_50amp" },
      { duesType: "other" },
      { duesType: "patron_dues" },
      { duesType: "base_dues" },
      { duesType: "rv_30amp" },
      { duesType: "supporter_dues" },
      { duesType: "standard_dues" },
    ];

    expect(sortDuesSummaryRows(rows).map((r) => r.duesType)).toEqual([
      "base_dues",
      "standard_dues",
      "supporter_dues",
      "patron_dues",
      "rv_30amp",
      "rv_50amp",
      "donation",
      "other",
    ]);
  });

  it("places unknown types after the known catalog, sorted by name", () => {
    const rows = [{ duesType: "zebra" }, { duesType: "base_dues" }, { duesType: "alpha" }, { duesType: null }];

    expect(sortDuesSummaryRows(rows).map((r) => r.duesType)).toEqual(["base_dues", "alpha", "zebra", null]);
  });

  it("does not mutate the input array", () => {
    const rows = [{ duesType: "donation" }, { duesType: "base_dues" }];
    const copy = [...rows];
    sortDuesSummaryRows(rows);
    expect(rows).toEqual(copy);
  });
});
