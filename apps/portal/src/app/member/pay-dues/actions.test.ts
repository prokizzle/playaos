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
    profileId: "user-123",
    role: "member",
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

// The save re-authorizes the scope the page bound (ADR-129) through the real
// authorizeSubmittedDuesScope; only the event access resolver is mocked.
const { mockResolveEventContextSelection, mockGetRequestEventContext } = vi.hoisted(() => ({
  mockResolveEventContextSelection: vi.fn(),
  mockGetRequestEventContext: vi.fn(),
}));
vi.mock("@playa-os/portal-auth", () => ({ resolveEventContextSelection: mockResolveEventContextSelection }));
// The event preference cookie (via the request event context) must never decide a save's scope.
vi.mock("@/lib/request-event-context", () => ({ getRequestEventContext: mockGetRequestEventContext }));

// Drizzle mocks — saveDuesTier issues:
//   1. SELECT from feeTiers (matching tier) → tier lookup w/ eligibilityRules
//   2. parallel SELECTs for context: memberCampYears.findFirst, commitments,
//      memberCommitments, memberAddOns
//   3. UPDATE profiles
// We model each table's `from(table)` so the chain can be inspected and
// returned per call. Queue per-table responses with `feeTiersRows`,
// `commitmentRows`, `memberCommitmentRows`, `memberAddOnRows`.

const mockUpdateWhere = vi.fn();
const mockInsertValues = vi.fn();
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
  const eventParticipations = { __table: "eventParticipations" } as unknown;
  const campParticipationDetails = { __table: "campParticipationDetails" } as unknown;
  const eventDuesPreferences = { __table: "eventDuesPreferences" } as unknown;
  return {
    feeTiers,
    commitments,
    memberCommitments,
    memberAddOns,
    memberCampYears,
    profiles,
    addOns,
    eventParticipations,
    campParticipationDetails,
    eventDuesPreferences,
  };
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
        const where = () => {
          // Awaiting `.where(...)` resolves to the table's queued rows. Calls
          // that further chain `.limit(n)` instead pull rows from the same
          // queue. We attach `limit` to the promise so both shapes work
          // without exposing a manual `then` (which Biome rightly flags).
          const promise = Promise.resolve(rowsFor(table)) as Promise<unknown[]> & {
            limit: (n: number) => Promise<unknown[]>;
          };
          promise.limit = () => Promise.resolve(rowsFor(table));
          return promise;
        };
        return { where, innerJoin: () => ({ where }) };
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
      insert: () => ({
        values: (values: unknown) => {
          mockInsertValues(values);
          return { onConflictDoUpdate: () => Promise.resolve() };
        },
      }),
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
  isNull: (col: unknown) => ({ __isNull: col }),
  or: (...args: unknown[]) => ({ __or: args }),
  notLike: (col: unknown, pattern: string) => ({ __notLike: [col, pattern] }),
}));

import { effectiveDefinitionsByName } from "@playa-os/portal-data/dues/definition-scope";
import { logError } from "@playa-os/portal-infra/errors/logger";

import type { DuesTierInfo } from "@/lib/content";

import { saveDuesTier } from "./actions";
import { keyCommitmentValuesByName, narrowCommitmentDefs } from "./derivations";
import { buildBlockedTiers } from "./eligibility";

const ANNUAL = "annual";

beforeEach(() => {
  vi.clearAllMocks();
  mockResolveEventContextSelection.mockReset();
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

    const result = await saveDuesTier(ANNUAL, "base");

    expect(result).toEqual({ success: true });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("looks up the base_dues fee tier but stores the member-facing `base` key (D2)", async () => {
    feeTiersRows = [{ id: "tier-1", name: "base_dues", eligibilityRules: [] }];

    const result = await saveDuesTier(ANNUAL, "base_dues");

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

    const result = await saveDuesTier(ANNUAL, "supporter");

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

    const result = await saveDuesTier(ANNUAL, "supporter");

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

    const result = await saveDuesTier(ANNUAL, "patron");

    expect(result).toEqual({ error: "Requires add-on: 11111111-1111-1111-1111-111111111111" });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects when the tier slug is not configured for the org", async () => {
    feeTiersRows = []; // tier lookup returns nothing

    const result = await saveDuesTier(ANNUAL, "unknown-tier" as never);

    expect(result).toEqual({ error: "Selected tier is not available for your camp." });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("returns a recoverable error when the load phase throws (transient DB failure)", async () => {
    // Force the memberCampYears.findFirst call to throw — simulates a
    // transient DB error during context load.
    memberCampYearsFindFirst.mockRejectedValueOnce(new Error("connection refused"));
    feeTiersRows = [{ id: "tier-1", name: "base", eligibilityRules: [] }];

    const result = await saveDuesTier(ANNUAL, "base");

    expect(result).toEqual({ error: "Could not load tier data, please try again." });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("writes the tier for the scope the form was rendered for, even when the preference cookie now says another event", async () => {
    // Another tab switched the preference to event B after this form rendered for event A.
    mockGetRequestEventContext.mockResolvedValue({ id: "event-B", status: "published" });
    mockResolveEventContextSelection.mockImplementation(async (_actor, selection: { eventId: string }) => ({
      id: selection.eventId,
      status: "published",
    }));
    feeTiersRows = [{ id: "tier-A-base", name: "base", eligibilityRules: [] }];

    const result = await saveDuesTier("event-A", "base");

    expect(result).toEqual({ success: true });
    expect(mockResolveEventContextSelection).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", profileId: "user-123" }),
      { eventId: "event-A", source: "url" },
      "read_member_event",
    );
    expect(mockGetRequestEventContext).not.toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-A", profileId: "user-123", feeTierId: "tier-A-base" }),
    );
    expect(mockInsertValues).not.toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-B" }));
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects a submitted event scope the member can no longer access, writing nothing", async () => {
    mockResolveEventContextSelection.mockResolvedValueOnce(undefined);
    feeTiersRows = [{ id: "tier-1", name: "base", eligibilityRules: [] }];

    const result = await saveDuesTier("event-A", "base");

    expect(result).toEqual({ error: "This event is no longer available for dues selection." });
    // An expected, user-driven rejection is not logged as an operational error.
    expect(logError).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  describe("same-named reusable and event-owned commitments (event-owned wins)", () => {
    const rule = { source: "commitment", field: "shifts", op: ">=", value: 3 };
    const reusable = {
      id: "reusable-shifts",
      name: "shifts",
      eventId: null,
      displayName: "Shifts",
      description: null,
      dataType: "integer",
      minValue: null,
      maxValue: null,
    };
    const eventOwned = { ...reusable, id: "event-shifts", eventId: "event-1" };
    const values = { "reusable-shifts": 5, "event-shifts": 1 };

    function pageBlocks(rows: (typeof reusable)[]) {
      const defs = narrowCommitmentDefs(effectiveDefinitionsByName(rows));
      const blocked = buildBlockedTiers(
        [{ id: "supporter" } as DuesTierInfo],
        [{ name: "supporter", eligibilityRules: [rule] }],
        {
          profile: { id: "user-123", transportMode: null },
          commitments: keyCommitmentValuesByName(defs, values),
          addOns: new Set(),
        },
        { commitments: defs, addOns: [] },
      );
      return "supporter" in blocked;
    }

    it.each([
      ["reusable first", [reusable, eventOwned]],
      ["event-owned first", [eventOwned, reusable]],
    ])("the page and the save agree regardless of row order (%s)", async (_label, rows) => {
      mockResolveEventContextSelection.mockResolvedValue({ id: "event-1", status: "published" });
      feeTiersRows = [{ id: "tier-1", name: "supporter", eligibilityRules: [rule] }];
      commitmentRows = rows;
      memberCommitmentRows = Object.entries(values).map(([commitmentId, value]) => ({ commitmentId, value }));

      const result = await saveDuesTier("event-1", "supporter");

      // The event-owned value (1) decides, not the shadowed reusable value (5).
      expect(pageBlocks(rows)).toBe(true);
      expect(result).toEqual({ error: "Requires Shifts >= 3" });
      expect(mockInsertValues).not.toHaveBeenCalled();
    });
  });
});
