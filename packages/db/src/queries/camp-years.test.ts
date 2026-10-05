import { beforeEach, describe, expect, it, vi } from "vitest";

const mockOnConflict = vi.fn(() => Promise.resolve());
const mockValues = vi.fn(() => ({ onConflictDoUpdate: () => mockOnConflict() }));
const mockInsert = vi.fn(() => ({ values: () => mockValues() }));

const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();

/** Results popped per `dbAdmin.select(...)` call, in call order. */
let selectResults: unknown[][] = [];
const mockSelect = vi.fn(() => {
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
    insert: () => mockInsert(),
    select: (...args: unknown[]) => mockSelect(...args),
    query: {
      memberCampYears: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
  },
}));

import {
  getCampYear,
  getExportPreviewCounts,
  getOperationalCampYear,
  getYearsAttended,
  isAttending,
  listCampYearsWithCounts,
  upsertCampYear,
} from "./camp-years";

describe("camp-years queries", () => {
  beforeEach(() => {
    mockInsert.mockClear();
    mockValues.mockClear();
    mockOnConflict.mockClear();
    mockFindFirst.mockReset();
    mockFindMany.mockReset();
    mockSelect.mockClear();
    selectResults = [];
  });

  it("upsertCampYear inserts with merged fields", async () => {
    await upsertCampYear("u1", 2025, "org-1", { notes: "x" });
    expect(mockInsert).toHaveBeenCalled();
    expect(mockOnConflict).toHaveBeenCalled();
  });

  it("getCampYear returns first match", async () => {
    mockFindFirst.mockResolvedValue({ year: 2025 });
    const row = await getCampYear("u1", 2025, "org-1");
    expect(row?.year).toBe(2025);
  });

  it("getYearsAttended maps year column", async () => {
    mockFindMany.mockResolvedValue([{ year: 2024 }, { year: 2025 }]);
    const years = await getYearsAttended("u1", "org-1");
    expect(years).toEqual([2024, 2025]);
  });

  it("isAttending is true when response is attending", async () => {
    mockFindFirst.mockResolvedValue({ attendanceResponse: "attending" });
    await expect(isAttending("u1", 2025, "org-1")).resolves.toBe(true);
  });

  it("isAttending is false when row missing", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    await expect(isAttending("u1", 2025, "org-1")).resolves.toBe(false);
  });

  it("isAttending is false when not attending", async () => {
    mockFindFirst.mockResolvedValue({ attendanceResponse: "maybe" });
    await expect(isAttending("u1", 2025, "org-1")).resolves.toBe(false);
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

  it("listCampYearsWithCounts returns [] with no camp years (no count queries)", async () => {
    selectResults = [[]];
    await expect(listCampYearsWithCounts("org-1")).resolves.toEqual([]);
    expect(mockSelect).toHaveBeenCalledTimes(1);
  });

  it("getOperationalCampYear prefers the newest planning/active year", async () => {
    selectResults = [
      [
        { year: 2026, status: "planning" },
        { year: 2025, status: "active" },
        { year: 2024, status: "finalized" },
      ],
    ];
    await expect(getOperationalCampYear("org-1")).resolves.toBe(2026);
  });

  it("getOperationalCampYear falls back to the newest year, then null", async () => {
    selectResults = [[{ year: 2024, status: "finalized" }]];
    await expect(getOperationalCampYear("org-1")).resolves.toBe(2024);

    selectResults = [[]];
    await expect(getOperationalCampYear("org-1")).resolves.toBeNull();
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
