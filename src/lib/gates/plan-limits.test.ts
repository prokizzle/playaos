import { describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.hoisted(() => vi.fn());
const mockSelect = vi.hoisted(() => vi.fn());

vi.mock("@/lib/drizzle", () => ({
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
});
