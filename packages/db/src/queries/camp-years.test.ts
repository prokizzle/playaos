import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();

/** Results popped per `dbAdmin.select(...)` call, in call order. */
let selectResults: unknown[][] = [];
const mockSelect = vi.fn((..._args: unknown[]) => {
  const result = selectResults.shift() ?? [];
  const chain: Record<string, unknown> = {
    from: () => chain,
    where: () => chain,
    orderBy: () => Promise.resolve(result),
    groupBy: () => Promise.resolve(result),
    // biome-ignore lint/suspicious/noThenProperty: the query builder is awaited directly
    then: (resolve: (v: unknown) => void) => resolve(result),
  };
  return chain;
});

vi.mock("../client", () => ({
  dbAdmin: {
    select: (...args: unknown[]) => mockSelect(...args),
    query: {
      memberCampYears: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
  },
}));

const mockPlacements = vi.fn();
vi.mock("./camp-year-finance-summary", () => ({
  getEventYearPlacements: (...args: unknown[]) => mockPlacements(...args),
}));

import { getExportPreviewCounts, getYearsAttended, listCampYearsWithCounts } from "./camp-years";

describe("camp-years queries", () => {
  beforeEach(() => {
    mockFindFirst.mockReset();
    mockFindMany.mockReset();
    mockSelect.mockClear();
    selectResults = [];
    mockPlacements.mockReset().mockResolvedValue([]);
  });

  it("getYearsAttended maps year column", async () => {
    mockFindMany.mockResolvedValue([{ year: 2024 }, { year: 2025 }]);
    const years = await getYearsAttended("u1", "org-1");
    expect(years).toEqual([2024, 2025]);
  });

  it("listCampYearsWithCounts zero-fills years with no members or dates", async () => {
    selectResults = [
      [
        { year: 2026, status: "active", orgId: "org-1" },
        { year: 2025, status: "finalized", orgId: "org-1" },
      ],
      [{ year: 2026, count: 42 }],
      [{ year: 2026, count: 7 }],
    ];
    const rows = await listCampYearsWithCounts("org-1");
    expect(rows).toEqual([
      expect.objectContaining({ year: 2026, memberCount: 42, dateCount: 7 }),
      expect.objectContaining({ year: 2025, memberCount: 0, dateCount: 0 }),
    ]);
  });

  it("listCampYearsWithCounts counts a year's annual dates plus its placed events' dates", async () => {
    mockPlacements.mockResolvedValue([
      { id: "ev-2026", name: "Main 2026", year: 2026 },
      { id: "ev-2024", name: "Old", year: 2024 },
      { id: "ev-undated", name: "Undated", year: null },
    ]);
    selectResults = [
      [
        { year: 2026, status: "active", orgId: "org-1" },
        { year: 2025, status: "finalized", orgId: "org-1" },
      ],
      [],
      [{ year: 2026, count: 2 }],
      [{ eventId: "ev-2026", count: 5 }],
    ];
    const rows = await listCampYearsWithCounts("org-1");
    expect(rows).toEqual([
      expect.objectContaining({ year: 2026, dateCount: 7 }),
      expect.objectContaining({ year: 2025, dateCount: 0 }),
    ]);
  });

  it("listCampYearsWithCounts returns [] with no camp years (no count queries)", async () => {
    selectResults = [[]];
    await expect(listCampYearsWithCounts("org-1")).resolves.toEqual([]);
    expect(mockSelect).toHaveBeenCalledTimes(1);
  });

  it("getExportPreviewCounts returns the three counts", async () => {
    selectResults = [[{ count: 42 }], [{ count: 5 }], [{ count: 9 }]];
    await expect(getExportPreviewCounts("org-1", 2026)).resolves.toEqual({
      memberCount: 42,
      menuCount: 5,
      shelterCount: 9,
    });
  });
});
