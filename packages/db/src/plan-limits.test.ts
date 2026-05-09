import { describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.hoisted(() => vi.fn());
const mockSelect = vi.hoisted(() => vi.fn());

vi.mock("./client", () => ({
  db: {
    query: {
      organizations: { findFirst: mockFindFirst },
    },
    select: mockSelect,
  },
}));

// Mock the count result chain
const mockCountChain = () => {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};
  chain.from = vi.fn().mockReturnValue(chain);
  chain.where = vi.fn().mockResolvedValue([{ count: 10 }]);
  mockSelect.mockReturnValue(chain);
  return chain;
};

import { checkPlanLimit } from "./plan-limits";

describe("checkPlanLimit", () => {
  it("passes when under member limit", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 5 }]);

    await expect(checkPlanLimit("org-1", "members")).resolves.toBeUndefined();
  });

  it("throws PlanLimitError when at member limit", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 10 }]);

    await expect(checkPlanLimit("org-1", "members")).rejects.toThrow("Your Free plan allows 10 members");
  });

  it("throws PlanLimitError when over member limit", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 15 }]);

    await expect(checkPlanLimit("org-1", "members")).rejects.toThrow("Your Free plan allows 10 members");
  });

  it("passes for camp plan with higher limits", async () => {
    mockFindFirst.mockResolvedValue({ plan: "camp" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 100 }]);

    await expect(checkPlanLimit("org-1", "members")).resolves.toBeUndefined();
  });

  it("defaults to free plan when org has no plan set", async () => {
    mockFindFirst.mockResolvedValue({ plan: null });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 10 }]);

    await expect(checkPlanLimit("org-1", "members")).rejects.toThrow("Your Free plan allows 10 members");
  });

  it("throws for customDomain boolean gate on free plan", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });

    await expect(checkPlanLimit("org-1", "customDomain")).rejects.toThrow("custom domains");
  });

  it("passes for customDomain on pro plan", async () => {
    mockFindFirst.mockResolvedValue({ plan: "camp" });

    await expect(checkPlanLimit("org-1", "customDomain")).resolves.toBeUndefined();
  });

  it("checks admin count for admins limit", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 5 }]);

    await expect(checkPlanLimit("org-1", "admins")).rejects.toThrow("Your Free plan allows 5 admin users");
  });

  it("passes for network plan with Infinity limits", async () => {
    mockFindFirst.mockResolvedValue({ plan: "network" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 9999 }]);

    await expect(checkPlanLimit("org-1", "members")).resolves.toBeUndefined();
  });

  it("checks broadcast count for broadcasts limit", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 100 }]);

    await expect(checkPlanLimit("org-1", "broadcasts")).rejects.toThrow("monthly broadcasts");
  });

  it("passes broadcasts when under limit on camp plan", async () => {
    mockFindFirst.mockResolvedValue({ plan: "camp" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 5 }]);

    await expect(checkPlanLimit("org-1", "broadcasts")).resolves.toBeUndefined();
  });

  it("defaults to free plan when org is not found", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 10 }]);

    await expect(checkPlanLimit("org-1", "members")).rejects.toThrow("Free");
  });

  it("handles unknown plan gracefully", async () => {
    mockFindFirst.mockResolvedValue({ plan: "unknown_plan" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 10 }]);

    // Falls back to PLANS.free
    await expect(checkPlanLimit("org-1", "members")).rejects.toThrow("Free");
  });

  it("returns 0 for members when DB returns empty result array", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });
    const chain = mockCountChain();
    // Empty result → row is undefined → row?.count ?? 0 = 0 (under limit)
    chain.where.mockResolvedValue([]);

    // Free plan limit for members is 10; count 0 means under limit → passes
    await expect(checkPlanLimit("org-1", "members")).resolves.toBeUndefined();
  });

  it("returns 0 for admins when DB returns empty result array", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([]);

    await expect(checkPlanLimit("org-1", "admins")).resolves.toBeUndefined();
  });

  it("returns 0 for broadcasts when DB returns empty result array", async () => {
    // Use "camp" plan (has a broadcast limit > 0) so count=0 passes the limit check
    mockFindFirst.mockResolvedValue({ plan: "camp" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([]);

    await expect(checkPlanLimit("org-1", "broadcasts")).resolves.toBeUndefined();
  });

  it("handles unknown limitName via switch default in getLimitValue (returns 0 → no limit throws)", async () => {
    // getLimitValue and countUsage switch default branches — only reachable via type coercion
    // max returned is 0, count is also 0, so 0 >= 0 = true → throws PlanLimitError
    mockFindFirst.mockResolvedValue({ plan: "free" });
    mockCountChain();

    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing runtime default branch
    await expect(checkPlanLimit("org-1", "unknown_limit" as any)).rejects.toThrow();
  });
});

describe("statusCountsAgainstMemberCap", () => {
  // Lock the predicate to the same status set that countUsage's `inArray` uses.
  // If the catalog drifts (e.g. someone adds "registered" to one but not the
  // other), every consumer test in the repo passes while production silently
  // double-counts or misses members. This test is the single tripwire.
  it.each([
    ["approved", true],
    ["active", true],
    ["applicant", false],
    ["registered", false],
    ["inactive", false],
    ["rejected", false],
    ["", false],
    ["APPROVED", false],
    ["active ", false],
  ])("%s → %s", async (status, expected) => {
    const { statusCountsAgainstMemberCap } = await import("./plan-limits");
    expect(statusCountsAgainstMemberCap(status)).toBe(expected);
  });
});

describe("statusCountsAgainstAdminCap", () => {
  // Mirrors statusCountsAgainstMemberCap — both predicates must stay in sync
  // with countUsage's inArray filter. This is the tripwire.
  it.each([
    ["approved", true],
    ["active", true],
    ["pending", false],
    ["registered", false],
    ["inactive", false],
    ["rejected", false],
    ["", false],
    ["APPROVED", false],
    ["active ", false],
  ])("%s → %s", async (status, expected) => {
    const { statusCountsAgainstAdminCap } = await import("./plan-limits");
    expect(statusCountsAgainstAdminCap(status)).toBe(expected);
  });
});
