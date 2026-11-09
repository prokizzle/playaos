import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindFirst, mockFindMany, mockSelect, mockInsertValues, mockLogError } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockFindMany: vi.fn(),
  mockSelect: vi.fn(),
  mockInsertValues: vi.fn(),
  mockLogError: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: mockLogError,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      memberCampYears: {
        findFirst: mockFindFirst,
        findMany: mockFindMany,
      },
    },
    select: mockSelect,
    insert: () => ({
      values: (vals: unknown) => {
        mockInsertValues(vals);
        return {
          onConflictDoUpdate: () => Promise.resolve(undefined),
        };
      },
    }),
  },
}));

import {
  buildCampYearMap,
  getCampYear,
  getCampYearsForUsers,
  getYearsAttended,
  isAttending,
  upsertCampYear,
} from "./camp-years";

describe("camp-years queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getCampYearsForUsers returns [] when userIds empty", async () => {
    await expect(getCampYearsForUsers([], 2026, "org-1")).resolves.toEqual([]);
  });

  it("getCampYearsForUsers selects scoped rows", async () => {
    const rows = [{ userId: "u1", arrivalDate: null, departureDate: null }];
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => Promise.resolve(rows),
      }),
    });
    await expect(getCampYearsForUsers(["u1"], 2026, "org-1")).resolves.toEqual(rows);
  });

  it("buildCampYearMap maps snake_case keys", () => {
    const m = buildCampYearMap([{ userId: "a", arrivalDate: "2026-08-01", departureDate: null }]);
    expect(m.get("a")).toEqual({ arrival_date: "2026-08-01", departure_date: null });
  });

  it("upsertCampYear inserts with conflict update", async () => {
    await upsertCampYear("u1", 2026, "org-1", { attendanceResponse: "attending" });
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("upsertCampYear refuses a non-ISO date before writing, for callers that bypass the writer", async () => {
    // playa-0i3qp.11.2.36: Postgres would store "2026-9-30", and member_camp_years has no date check.
    await expect(upsertCampYear("u1", 2026, "org-1", { departureDate: "2026-9-30" })).rejects.toMatchObject({
      code: "VALIDATION",
      fields: { departureDate: "Must be a date (YYYY-MM-DD)" },
    });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("getCampYear uses findFirst", async () => {
    mockFindFirst.mockResolvedValue({ userId: "u1", year: 2026 });
    await expect(getCampYear("u1", 2026, "org-1")).resolves.toEqual({ userId: "u1", year: 2026 });
  });

  it("getYearsAttended returns sorted years", async () => {
    mockFindMany.mockResolvedValue([{ year: 2024 }, { year: 2026 }]);
    await expect(getYearsAttended("u1", "org-1")).resolves.toEqual([2024, 2026]);
  });

  it("getYearsAttended returns [] and logs on error", async () => {
    mockFindMany.mockRejectedValue(new Error("db down"));
    await expect(getYearsAttended("u1", "org-1")).resolves.toEqual([]);
    expect(mockLogError).toHaveBeenCalled();
  });

  it("isAttending is true only when response is attending", async () => {
    mockFindFirst.mockResolvedValueOnce({ attendanceResponse: "attending" });
    await expect(isAttending("u1", 2026, "org-1")).resolves.toBe(true);

    mockFindFirst.mockResolvedValueOnce({ attendanceResponse: "maybe" });
    await expect(isAttending("u1", 2026, "org-1")).resolves.toBe(false);

    mockFindFirst.mockResolvedValueOnce(undefined);
    await expect(isAttending("u1", 2026, "org-1")).resolves.toBe(false);
  });
});
