import { beforeEach, describe, expect, it, vi } from "vitest";

const mockOnConflict = vi.fn(() => Promise.resolve());
const mockValues = vi.fn(() => ({ onConflictDoUpdate: () => mockOnConflict() }));
const mockInsert = vi.fn(() => ({ values: () => mockValues() }));

const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();

vi.mock("../client", () => ({
  dbAdmin: {
    insert: () => mockInsert(),
    query: {
      memberCampYears: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
  },
}));

import { getCampYear, getYearsAttended, isAttending, upsertCampYear } from "./camp-years";

describe("camp-years queries", () => {
  beforeEach(() => {
    mockInsert.mockClear();
    mockValues.mockClear();
    mockOnConflict.mockClear();
    mockFindFirst.mockReset();
    mockFindMany.mockReset();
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
});
