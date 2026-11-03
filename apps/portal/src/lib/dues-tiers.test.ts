import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindMany = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      feeTiers: {
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  getDefaultOrgId: vi.fn().mockResolvedValue("default-org"),
}));

import { feeTiers } from "@playa-os/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import { getDuesTiers } from "./dues-tiers";

describe("getDuesTiers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns mapped DB rows when present (excludes RV tiers)", async () => {
    mockFindMany.mockResolvedValueOnce([
      {
        name: "base",
        displayName: "Base",
        amount: "100",
        guideline: "g1",
        description: "d1",
      },
      {
        name: "rv_30amp",
        displayName: "RV 30A",
        amount: "1500",
        guideline: null,
        description: null,
      },
      {
        name: "supporter",
        displayName: "Supporter",
        amount: "500",
        guideline: null,
        description: null,
      },
    ]);

    const result = await getDuesTiers(2026, "org-1");

    expect(result).toEqual([
      { id: "base", name: "Base", amount: 100, guideline: "g1", description: "d1" },
      { id: "supporter", name: "Supporter", amount: 500, guideline: "", description: "" },
    ]);
  });

  it("returns empty array when DB has no non-RV tiers (no hardcoded fallback)", async () => {
    mockFindMany.mockResolvedValueOnce([]);

    const result = await getDuesTiers(2026, "org-1");

    expect(result).toEqual([]);
  });

  it("returns empty array when DB has only RV tiers (filtered out, no fallback)", async () => {
    mockFindMany.mockResolvedValueOnce([
      { name: "rv_30amp", displayName: "RV 30A", amount: "1500", guideline: null, description: null },
      { name: "rv_50amp", displayName: "RV 50A", amount: "2000", guideline: null, description: null },
    ]);

    const result = await getDuesTiers(2026, "org-1");

    expect(result).toEqual([]);
  });

  it("does not return the legacy 995 fallback amount when DB is empty", async () => {
    mockFindMany.mockResolvedValueOnce([]);

    const result = await getDuesTiers(2026, "org-1");

    expect(result.some((t) => t.amount === 995)).toBe(false);
  });

  it("filters by isActive=true (inactive tiers excluded by the query)", async () => {
    mockFindMany.mockResolvedValueOnce([]);

    await getDuesTiers(2026, "org-1");

    // Inspect the where arg actually passed to drizzle's findMany — must include
    // the isActive=true filter, otherwise the admin toggle has no member-side effect.
    const callArgs = mockFindMany.mock.calls[0]?.[0] as { where: unknown } | undefined;
    expect(callArgs?.where).toEqual(
      and(isNull(feeTiers.eventId), eq(feeTiers.year, 2026), eq(feeTiers.isActive, true), eq(feeTiers.orgId, "org-1")),
    );
  });

  it("scopes to the event instead of the year when an eventId is given", async () => {
    mockFindMany.mockResolvedValueOnce([]);

    await getDuesTiers(2026, "org-1", "event-1");

    const callArgs = mockFindMany.mock.calls[0]?.[0] as { where: unknown } | undefined;
    expect(callArgs?.where).toEqual(
      and(eq(feeTiers.eventId, "event-1"), eq(feeTiers.isActive, true), eq(feeTiers.orgId, "org-1")),
    );
  });
});
