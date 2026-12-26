import { describe, expect, it } from "vitest";

import { buildMonth, monthsCovered } from "./calendar";

describe("monthsCovered", () => {
  it("lists every month a range touches, once, in order", () => {
    expect(
      monthsCovered([
        { id: "a", title: "Build", start: "2031-08-28", end: "2031-09-02" },
        { id: "b", title: "Meeting", start: "2031-06-10", end: null },
        { id: "c", title: "Burn", start: "2031-09-01", end: null },
      ]),
    ).toEqual(["2031-06", "2031-08", "2031-09"]);
  });
});

describe("buildMonth", () => {
  const grid = buildMonth("2031-08", [{ id: "a", title: "Build", start: "2031-08-28", end: "2031-09-02" }]);

  it("starts on the Sunday on or before the 1st and covers whole weeks", () => {
    // 1 August 2031 is a Friday.
    expect(grid.weeks[0]?.[0]?.date).toBe("2031-07-27");
    expect(grid.weeks.every((week) => week.length === 7)).toBe(true);
    expect(grid.weeks.at(-1)?.at(-1)?.date).toBe("2031-09-06");
  });

  it("marks days outside the month and places multi-day items on each day", () => {
    const days = grid.weeks.flat();
    expect(days.find((d) => d.date === "2031-07-31")?.inMonth).toBe(false);
    const withBuild = days.filter((d) => d.items.length > 0).map((d) => d.date);
    expect(withBuild).toEqual(["2031-08-28", "2031-08-29", "2031-08-30", "2031-08-31", "2031-09-01", "2031-09-02"]);
  });
});
