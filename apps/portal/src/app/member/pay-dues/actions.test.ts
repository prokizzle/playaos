import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock analytics
vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { DUES_TIER_SELECTED: "Dues Tier Selected" },
  track: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    userId: "user-123",
  }),
}));

// Mock logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock cache
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberPayDues: vi.fn(),
  },
}));

// Drizzle mocks — saveDuesTier issues:
//   1. SELECT from feeTiers (matching tier) → tier lookup w/ eligibilityRules
//   2. parallel SELECTs for context: memberCampYears.findFirst, commitments,
//      memberCommitments, memberAddOns
//   3. UPDATE profiles
// We model each table's `from(table)` so the chain can be inspected and
// returned per call. Queue per-table responses with `feeTiersRows`,
// `commitmentRows`, `memberCommitmentRows`, `memberAddOnRows`.

const mockUpdateWhere = vi.fn();
const mockUpdateSet = vi.fn();
const memberCampYearsFindFirst = vi.fn();

let feeTiersRows: unknown[] = [];
let commitmentRows: unknown[] = [];
let memberCommitmentRows: unknown[] = [];
let memberAddOnRows: unknown[] = [];
let addOnDefRows: unknown[] = [];

vi.mock("@playa-os/db/schema", () => {
  // Identity sentinels so the `from(table)` switch can dispatch.
  const feeTiers = { __table: "feeTiers" } as unknown;
  const commitments = { __table: "commitments" } as unknown;
  const memberCommitments = { __table: "memberCommitments" } as unknown;
  const memberAddOns = { __table: "memberAddOns" } as unknown;
  const memberCampYears = { __table: "memberCampYears" } as unknown;
  const profiles = { __table: "profiles" } as unknown;
  const addOns = { __table: "addOns" } as unknown;
  return { feeTiers, commitments, memberCommitments, memberAddOns, memberCampYears, profiles, addOns };
});

// Returns the queued rows for `table` — either via `.limit()` (feeTiers) or
// when the un-limited promise is awaited directly (the bare `.where()` calls).
function rowsFor(table: { __table: string }): unknown[] {
  switch (table.__table) {
    case "feeTiers":
      return feeTiersRows;
    case "commitments":
      return commitmentRows;
    case "memberCommitments":
      return memberCommitmentRows;
    case "memberAddOns":
      return memberAddOnRows;
    case "addOns":
      return addOnDefRows;
    default:
      return [];
  }
}

vi.mock("@playa-os/db/client", () => {
  function selectChain(_columns: unknown) {
    return {
      from(table: { __table: string }) {
        return {
          where: () => {
            // Awaiting `.where(...)` resolves to the table's queued rows. Calls
            // that further chain `.limit(n)` instead pull rows from the same
            // queue. We attach `limit` to the promise so both shapes work
            // without exposing a manual `then` (which Biome rightly flags).
            const promise = Promise.resolve(rowsFor(table)) as Promise<unknown[]> & {
              limit: (n: number) => Promise<unknown[]>;
            };
            promise.limit = () => Promise.resolve(rowsFor(table));
            return promise;
          },
        };
      },
    };
  }

  return {
    dbAdmin: {
      query: {
        memberCampYears: {
          findFirst: (...args: unknown[]) => memberCampYearsFindFirst(...args),
        },
      },
      select: (columns: unknown) => selectChain(columns),
      update: () => ({
        set: (values: unknown) => {
          mockUpdateSet(values);
          return {
            where: (...args: unknown[]) => {
              mockUpdateWhere(...args);
              return Promise.resolve();
            },
          };
        },
      }),
    },
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => ({ __and: args }),
  eq: (a: unknown, b: unknown) => ({ __eq: [a, b] }),
  notLike: (col: unknown, pattern: string) => ({ __notLike: [col, pattern] }),
}));

import { saveDuesTier } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  mockUpdateWhere.mockResolvedValue(undefined);
  feeTiersRows = [];
  commitmentRows = [];
  memberCommitmentRows = [];
  memberAddOnRows = [];
  addOnDefRows = [];
  memberCampYearsFindFirst.mockResolvedValue({ transportMode: null });
});

describe("saveDuesTier", () => {
  it("saves the tier when the tier has no eligibility rules", async () => {
    feeTiersRows = [{ id: "tier-1", name: "base", eligibilityRules: [] }];

    const result = await saveDuesTier("base");

    expect(result).toEqual({ success: true });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("looks up the base_dues fee tier but stores the member-facing `base` key (D2)", async () => {
    feeTiersRows = [{ id: "tier-1", name: "base_dues", eligibilityRules: [] }];

    const result = await saveDuesTier("base_dues");

    expect(result).toEqual({ success: true });
    // profiles.selected_dues_tier's CHECK allows `base`, not `base_dues`.
    expect(mockUpdateSet).toHaveBeenCalledWith({ selectedDuesTier: "base" });
  });

  it("saves the tier when a commitment rule passes", async () => {
    feeTiersRows = [
      {
        id: "tier-1",
        name: "supporter",
        eligibilityRules: [{ source: "commitment", field: "shifts", op: ">=", value: 3 }],
      },
    ];
    commitmentRows = [{ id: "c1", name: "shifts" }];
    memberCommitmentRows = [{ commitmentId: "c1", value: 5 }];

    const result = await saveDuesTier("supporter");

    expect(result).toEqual({ success: true });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("rejects when a commitment rule fails, with the rule's human reason", async () => {
    feeTiersRows = [
      {
        id: "tier-1",
        name: "supporter",
        eligibilityRules: [{ source: "commitment", field: "shifts", op: ">=", value: 3 }],
      },
    ];
    commitmentRows = [{ id: "c1", name: "shifts" }];
    memberCommitmentRows = [{ commitmentId: "c1", value: 1 }];

    const result = await saveDuesTier("supporter");

    expect(result).toEqual({ error: "Requires shifts >= 3" });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects when a required add-on has not been purchased", async () => {
    feeTiersRows = [
      {
        id: "tier-1",
        name: "patron",
        eligibilityRules: [{ source: "add_on", op: "purchased", addOnId: "11111111-1111-1111-1111-111111111111" }],
      },
    ];
    memberAddOnRows = []; // no purchased add-ons

    const result = await saveDuesTier("patron");

    expect(result).toEqual({ error: "Requires add-on: 11111111-1111-1111-1111-111111111111" });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects when the tier slug is not configured for the org", async () => {
    feeTiersRows = []; // tier lookup returns nothing

    const result = await saveDuesTier("unknown-tier" as never);

    expect(result).toEqual({ error: "Selected tier is not available for your camp." });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("returns a recoverable error when the load phase throws (transient DB failure)", async () => {
    // Force the memberCampYears.findFirst call to throw — simulates a
    // transient DB error during context load.
    memberCampYearsFindFirst.mockRejectedValueOnce(new Error("connection refused"));
    feeTiersRows = [{ id: "tier-1", name: "base", eligibilityRules: [] }];

    const result = await saveDuesTier("base");

    expect(result).toEqual({ error: "Could not load tier data, please try again." });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });
});
