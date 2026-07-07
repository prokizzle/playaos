import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.hoisted(() => vi.fn());
const mockSelect = vi.hoisted(() => vi.fn());
const mockTransaction = vi.hoisted(() => vi.fn());
const mockTxExecute = vi.hoisted(() => vi.fn());

vi.mock("./client", () => ({
  dbAdmin: {
    query: {
      organizations: { findFirst: mockFindFirst },
    },
    select: mockSelect,
    transaction: mockTransaction,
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

import { checkPlanLimit, runWithCapGate, runWithOrgLock } from "./plan-limits";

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

  it("throws for campScopedMarketplace boolean gate on free plan", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });

    await expect(checkPlanLimit("org-1", "campScopedMarketplace")).rejects.toThrow("camp-scoped marketplace");
  });

  it("passes for campScopedMarketplace on camp plan", async () => {
    mockFindFirst.mockResolvedValue({ plan: "camp" });

    await expect(checkPlanLimit("org-1", "campScopedMarketplace")).resolves.toBeUndefined();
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

  it.each([
    // Empty DB result → count 0 → under limit → passes
    ["members", "free"],
    ["admins", "free"],
    // broadcasts need a plan with a non-zero limit so count=0 passes
    ["broadcasts", "camp"],
  ] as const)("returns 0 for %s when DB returns empty result array", async (limitName, plan) => {
    mockFindFirst.mockResolvedValue({ plan });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([]);

    await expect(checkPlanLimit("org-1", limitName)).resolves.toBeUndefined();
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

describe("runWithOrgLock", () => {
  beforeEach(() => {
    mockTransaction.mockReset();
    mockTxExecute.mockReset();
    mockFindFirst.mockReset();
    mockSelect.mockReset();
  });

  it("throws when the org row is missing after FOR UPDATE", async () => {
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        execute: mockTxExecute,
        query: { organizations: { findFirst: mockFindFirst } },
        select: mockSelect,
      };
      mockTxExecute.mockResolvedValue([]);
      return fn(tx);
    });

    await expect(runWithOrgLock("missing-org", async () => "nope")).rejects.toThrow(
      "Organization not found: missing-org",
    );
  });

  it("passes the transaction handle to the action and returns its result", async () => {
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        execute: mockTxExecute,
        query: { organizations: { findFirst: mockFindFirst } },
        select: mockSelect,
      };
      mockTxExecute.mockResolvedValue([{ id: "org-1" }]);
      return fn(tx);
    });

    const result = await runWithOrgLock("org-1", async (tx) => ({ sawTx: Boolean(tx) }));

    expect(result).toEqual({ sawTx: true });
    expect(mockTxExecute).toHaveBeenCalledOnce();
  });
});

describe("runWithCapGate", () => {
  beforeEach(() => {
    mockTransaction.mockReset();
    mockTxExecute.mockReset();
    mockFindFirst.mockReset();
    mockSelect.mockReset();
  });

  it("runs checkPlanLimit then the action for a single limit name", async () => {
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const chain: Record<string, ReturnType<typeof vi.fn>> = {};
      chain.from = vi.fn().mockReturnValue(chain);
      chain.where = vi.fn().mockResolvedValue([{ count: 0 }]);
      const tx = {
        execute: mockTxExecute,
        query: { organizations: { findFirst: mockFindFirst } },
        select: vi.fn().mockReturnValue(chain),
      };
      mockTxExecute.mockResolvedValue([{ id: "org-1" }]);
      mockFindFirst.mockResolvedValue({ plan: "free" });
      return fn(tx);
    });

    const result = await runWithCapGate("org-1", "members", async () => "ok");

    expect(result).toBe("ok");
  });

  it("checks each limit when given an array of names", async () => {
    let selectCallCount = 0;
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const chain: Record<string, ReturnType<typeof vi.fn>> = {};
      chain.from = vi.fn().mockReturnValue(chain);
      chain.where = vi.fn().mockImplementation(() => {
        selectCallCount += 1;
        return Promise.resolve([{ count: 0 }]);
      });
      const tx = {
        execute: mockTxExecute,
        query: { organizations: { findFirst: mockFindFirst } },
        select: vi.fn().mockReturnValue(chain),
      };
      mockTxExecute.mockResolvedValue([{ id: "org-1" }]);
      mockFindFirst.mockResolvedValue({ plan: "free" });
      return fn(tx);
    });

    await runWithCapGate("org-1", ["members", "admins"], async () => undefined);

    expect(mockFindFirst).toHaveBeenCalledTimes(2);
    expect(selectCallCount).toBe(2);
  });

  it("surfaces PlanLimitError from checkPlanLimit before running the action", async () => {
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const chain: Record<string, ReturnType<typeof vi.fn>> = {};
      chain.from = vi.fn().mockReturnValue(chain);
      chain.where = vi.fn().mockResolvedValue([{ count: 99 }]);
      const tx = {
        execute: mockTxExecute,
        query: { organizations: { findFirst: mockFindFirst } },
        select: vi.fn().mockReturnValue(chain),
      };
      mockTxExecute.mockResolvedValue([{ id: "org-1" }]);
      mockFindFirst.mockResolvedValue({ plan: "free" });
      return fn(tx);
    });

    const action = vi.fn();
    await expect(runWithCapGate("org-1", "members", action)).rejects.toThrow(/members/);
    expect(action).not.toHaveBeenCalled();
  });
});
