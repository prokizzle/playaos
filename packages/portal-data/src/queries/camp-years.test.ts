import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindMany, mockLogError } = vi.hoisted(() => ({
  mockFindMany: vi.fn(),
  mockLogError: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: mockLogError,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { memberCampYears: { findMany: mockFindMany } },
  },
}));

import { buildCampYearMap, getYearsAttended } from "./camp-years";

describe("camp-years queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("buildCampYearMap maps snake_case keys", () => {
    const m = buildCampYearMap([{ userId: "a", arrivalDate: "2026-08-01", departureDate: null }]);
    expect(m.get("a")).toEqual({ arrival_date: "2026-08-01", departure_date: null });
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
});
