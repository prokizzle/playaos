import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock auth context
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

const mockHasAdminRole = vi.hoisted(() => vi.fn().mockResolvedValue(true));
const mockGetActiveYear = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ year: new Date().getFullYear(), status: "active" }),
);

vi.mock("@playa-os/portal-auth/roles", () => ({
  hasAdminRole: mockHasAdminRole,
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: mockGetActiveYear,
}));

// Drizzle mock helpers
const mockInsertValues = vi.fn();
const mockUpdateWhere = vi.fn();
const mockUpdateReturning = vi.fn();
const mockDeleteReturning = vi.fn();
// FIFO queue of results for the chained `dbAdmin.select().from().where().limit()` —
// deleteFeeTier issues three such selects (duesPayments, feeAssignments,
// pricingWindows) in parallel.
const mockSelectQueue: Array<Array<{ id?: string; name?: string; year?: number }>> = [];

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: () => ({
      values: (...args: unknown[]) => mockInsertValues(...args),
    }),
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => {
          // `update().set().where()` is awaited directly by updateFeeTier, AND has
          // `.returning()` chained by setFeeTierActive. Return a Promise with
          // `.returning` attached as a non-enumerable property to satisfy both.
          const promise = Promise.resolve(mockUpdateWhere(...args)) as Promise<unknown> & {
            returning: () => unknown;
          };
          promise.returning = () => mockUpdateReturning(...args);
          return promise;
        },
      }),
    }),
    delete: () => ({
      where: (...args: unknown[]) => ({
        returning: () => mockDeleteReturning(...args),
      }),
    }),
    select: () => ({
      from: () => ({
        // `select().from().where()` is sometimes awaited directly (the
        // commitment/add-on reference lookups in updateTierEligibilityRules)
        // and sometimes chained with `.limit()` (the tier lookup + delete-ref
        // guards). Lazy-shift the queue so a single call consumes one entry
        // regardless of which terminal method (await vs `.limit()`) the
        // caller uses.
        where: () => {
          let resolved: Array<{ id: string; name?: string }> | undefined;
          const shift = () => {
            if (resolved === undefined) resolved = mockSelectQueue.shift() ?? [];
            return resolved;
          };
          return {
            // biome-ignore lint/suspicious/noThenProperty: intentional thenable — the chain is awaited directly by some call sites
            then: (onFulfilled: (v: unknown) => unknown) => Promise.resolve(shift()).then(onFulfilled),
            limit: () => Promise.resolve(shift()),
          };
        },
      }),
    }),
    query: {
      campYears: { findFirst: vi.fn().mockResolvedValue({ year: new Date().getFullYear(), status: "active" }) },
    },
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    settingsFees: vi.fn(),
    memberPayDues: vi.fn(),
  },
}));

import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import {
  createFeeTier,
  createRvFeeTier,
  deleteFeeTier,
  setFeeTierActive,
  updateFeeTier,
  updateTierEligibilityRules,
} from "./actions";

const FINANCE_ERROR_MESSAGE = "Finance role required.";

describe("updateFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("updates fee tier and invalidates cache (admin + member)", async () => {
    const formData = new FormData();
    formData.set("display_name", "Standard");
    formData.set("amount", "500");

    await updateFeeTier("tier-1", formData);

    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error("DB error"));

    const formData = new FormData();
    formData.set("display_name", "Standard");
    formData.set("amount", "500");

    await updateFeeTier("tier-1", formData);

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "updateFeeTier" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const formData = new FormData();
    formData.set("display_name", "Standard");
    formData.set("amount", "500");

    await updateFeeTier("tier-1", formData);

    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "updateFeeTier",
    });
  });
});

describe("createFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockInsertValues.mockReturnValue(undefined);
  });

  it("inserts fee tier with current year and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("name", "standard");
    formData.set("display_name", "Standard");
    formData.set("amount", "750");

    await createFeeTier(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "standard",
        displayName: "Standard",
        amount: "750",
        year: new Date().getFullYear(),
        guideline: null,
        description: null,
      }),
    );
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("Insert failed");
    });

    const formData = new FormData();
    formData.set("name", "standard");
    formData.set("display_name", "Standard");
    formData.set("amount", "750");

    await createFeeTier(formData);

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "createFeeTier" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const formData = new FormData();
    formData.set("name", "standard");
    formData.set("display_name", "Standard");
    formData.set("amount", "750");

    await createFeeTier(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "createFeeTier",
    });
  });

  it("rejects slugs that start with rv_ and does not insert", async () => {
    const formData = new FormData();
    formData.set("name", "rv_30amp");
    formData.set("display_name", "30-Amp RV");
    formData.set("amount", "200");

    await createFeeTier(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("rv_") }), {
      action: "createFeeTier",
    });
  });

  it("rejects amounts that parseFloat accepts but Number() rejects (e.g. '10abc')", async () => {
    const formData = new FormData();
    formData.set("name", "standard");
    formData.set("display_name", "Standard");
    formData.set("amount", "10abc");

    await createFeeTier(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining("valid non-negative amount") }),
      { action: "createFeeTier" },
    );
  });
});

describe("createRvFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockInsertValues.mockReturnValue(undefined);
    mockGetActiveYear.mockResolvedValue({ year: new Date().getFullYear(), status: "active" });
  });

  it("inserts an RV tier with rv_ prefix and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("name", "30amp");
    formData.set("display_name", "30-Amp RV Hookup");
    formData.set("amount", "200");

    await createRvFeeTier(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "rv_30amp",
        displayName: "30-Amp RV Hookup",
        amount: "200",
        year: new Date().getFullYear(),
      }),
    );
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("strips the rv_ prefix from the input name to avoid double-prefixing", async () => {
    const formData = new FormData();
    formData.set("name", "rv_50amp");
    formData.set("display_name", "50-Amp RV Hookup");
    formData.set("amount", "300");

    await createRvFeeTier(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ name: "rv_50amp" }));
  });

  it("rejects when suffix is empty (bare rv_ input) and does not insert", async () => {
    const formData = new FormData();
    formData.set("name", "rv_");
    formData.set("display_name", "RV");
    formData.set("amount", "100");

    await createRvFeeTier(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalled();
  });

  it("rejects negative amounts and does not insert", async () => {
    const formData = new FormData();
    formData.set("name", "30amp");
    formData.set("display_name", "30-Amp RV");
    formData.set("amount", "-50");

    await createRvFeeTier(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalled();
  });

  it("refuses when caller lacks finance role and does not insert", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const formData = new FormData();
    formData.set("name", "30amp");
    formData.set("display_name", "30-Amp RV");
    formData.set("amount", "200");

    await createRvFeeTier(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "createRvFeeTier",
    });
  });

  it("rejects when no active camp year is configured and does not insert", async () => {
    mockGetActiveYear.mockResolvedValueOnce(undefined);

    const formData = new FormData();
    formData.set("name", "30amp");
    formData.set("display_name", "30-Amp RV");
    formData.set("amount", "200");

    await createRvFeeTier(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining("No active camp year") }),
      { action: "createRvFeeTier" },
    );
  });
});

describe("deleteFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockSelectQueue.length = 0;
  });

  it("deletes the tier scoped to org and invalidates cache", async () => {
    // No references in duesPayments, feeAssignments, or pricingWindows
    mockSelectQueue.push([], [], []);
    mockDeleteReturning.mockResolvedValueOnce([{ id: "tier-1" }]);

    await deleteFeeTier("tier-1");

    expect(mockDeleteReturning).toHaveBeenCalled();
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockSelectQueue.push([], [], []);
    mockDeleteReturning.mockResolvedValueOnce([]);

    await deleteFeeTier("tier-from-another-org");

    // No invalidation when no rows were touched
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    // ValidationError surfaced via withErrorHandling → logError captures it
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "deleteFeeTier" });
  });

  it("captures exception on DB error and does not invalidate cache", async () => {
    mockSelectQueue.push([], [], []);
    mockDeleteReturning.mockRejectedValueOnce(new Error("DB down"));

    await deleteFeeTier("tier-1");

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "deleteFeeTier" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("refuses delete when the tier is referenced by a dues_payments row", async () => {
    // duesPayments returns a referencing row; feeAssignments and pricingWindows empty
    mockSelectQueue.push([{ id: "payment-1" }], [], []);

    await deleteFeeTier("tier-in-use");

    // Delete must NOT be issued, cache must NOT be invalidated
    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    // ValidationError logged with the in-use message via withErrorHandling
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          "This tier has pricing windows, payments, or assignments configured — deactivate it instead of deleting.",
      }),
      { action: "deleteFeeTier" },
    );
  });

  it("refuses delete when the tier is referenced by a fee_assignments row", async () => {
    // duesPayments empty; feeAssignments returns a referencing row; pricingWindows empty
    mockSelectQueue.push([], [{ id: "assignment-1" }], []);

    await deleteFeeTier("tier-in-use");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          "This tier has pricing windows, payments, or assignments configured — deactivate it instead of deleting.",
      }),
      { action: "deleteFeeTier" },
    );
  });

  it("refuses delete when the tier is referenced by a pricing_windows row", async () => {
    // duesPayments and feeAssignments empty; pricingWindows returns a referencing row.
    // Without this guard the FK's ON DELETE CASCADE would silently drop the windows.
    mockSelectQueue.push([], [], [{ id: "window-1" }]);

    await deleteFeeTier("tier-in-use");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          "This tier has pricing windows, payments, or assignments configured — deactivate it instead of deleting.",
      }),
      { action: "deleteFeeTier" },
    );
  });

  it("refuses when caller lacks finance role and does not query refs or delete", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await deleteFeeTier("tier-1");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "deleteFeeTier",
    });
  });
});

describe("setFeeTierActive", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
  });

  it("toggles isActive scoped to org and invalidates cache", async () => {
    mockUpdateReturning.mockResolvedValueOnce([{ id: "tier-1" }]);

    await setFeeTierActive("tier-1", false);

    expect(mockUpdateReturning).toHaveBeenCalled();
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    await setFeeTierActive("tier-from-another-org", true);

    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "setFeeTierActive" });
  });

  it("captures exception on DB error and does not invalidate cache", async () => {
    mockUpdateReturning.mockRejectedValueOnce(new Error("DB down"));

    await setFeeTierActive("tier-1", true);

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "setFeeTierActive" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await setFeeTierActive("tier-1", true);

    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "setFeeTierActive",
    });
  });
});

describe("updateTierEligibilityRules", () => {
  const ADDON_UUID = "11111111-1111-4111-8111-111111111111";

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockSelectQueue.length = 0;
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("persists a valid rule set scoped to org and invalidates cache", async () => {
    // 1. tier lookup (.limit) → 1 row; 2. commitments lookup → match; 3. addOns lookup → match
    mockSelectQueue.push(
      [{ id: "tier-1", year: new Date().getFullYear() }],
      [{ name: "shifts_pledged" }],
      [{ id: ADDON_UUID }],
    );
    const rules = [
      { source: "commitment", field: "shifts_pledged", op: ">=", value: 2 },
      { source: "add_on", op: "purchased", addOnId: ADDON_UUID },
    ];

    const result = await updateTierEligibilityRules("tier-1", JSON.stringify(rules));

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("rejects invalid JSON without writing", async () => {
    const result = await updateTierEligibilityRules("tier-1", "not-json");

    expect(result.success).toBe(false);
    expect(result.error).toBe("Invalid JSON payload.");
    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
  });

  it("rejects a rule that fails Zod validation", async () => {
    // Bad op for profile source
    const result = await updateTierEligibilityRules(
      "tier-1",
      JSON.stringify([{ source: "profile", field: "transportMode", op: "bogus", value: "x" }]),
    );

    expect(result.success).toBe(false);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects when the tier is in another org", async () => {
    mockSelectQueue.push([]); // tier lookup returns nothing
    const result = await updateTierEligibilityRules("tier-from-another-org", JSON.stringify([]));

    expect(result.success).toBe(false);
    expect(result.error).toBe("Tier not found.");
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects when a commitment field is not defined for this org+year", async () => {
    mockSelectQueue.push(
      [{ id: "tier-1", year: 2026 }],
      [], // commitments lookup → nothing matches
    );
    const result = await updateTierEligibilityRules(
      "tier-1",
      JSON.stringify([{ source: "commitment", field: "unknown_thing", op: "eq", value: 1 }]),
    );

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Unknown commitment/);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects when an add-on id is not defined for this org+year", async () => {
    mockSelectQueue.push(
      [{ id: "tier-1", year: 2026 }],
      [], // add-ons lookup → nothing matches
    );
    const result = await updateTierEligibilityRules(
      "tier-1",
      JSON.stringify([{ source: "add_on", op: "purchased", addOnId: ADDON_UUID }]),
    );

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Unknown add-on/);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("refuses when caller lacks finance role", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const result = await updateTierEligibilityRules("tier-1", JSON.stringify([]));

    expect(result.success).toBe(false);
    expect(result.error).toBe(FINANCE_ERROR_MESSAGE);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects an add-on reference that is not flagged counts_for_tier_eligibility", async () => {
    // The action's add-on lookup filters by counts_for_tier_eligibility=true.
    // An add-on that exists but lacks the flag is reported as Unknown — we
    // simulate that by returning no rows from the filtered lookup.
    mockSelectQueue.push(
      [{ id: "tier-1", year: 2026 }],
      [], // filtered add-on lookup returns nothing
    );
    const result = await updateTierEligibilityRules(
      "tier-1",
      JSON.stringify([{ source: "add_on", op: "purchased", addOnId: ADDON_UUID }]),
    );

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Unknown add-on/);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects a commitment rule using the in operator (only comparison ops allowed)", async () => {
    // Slice-1 round-2 split commitmentRule's op enum to COMPARISON_OPS
    // (eq/neq/>=/<=) only; `in` is a profile-inclusion op and must not be
    // accepted on a commitment rule. This guards against regression of that
    // split.
    const result = await updateTierEligibilityRules(
      "tier-1",
      JSON.stringify([{ source: "commitment", field: "shifts_pledged", op: "in", value: [1, 2] }]),
    );

    expect(result.success).toBe(false);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });
});

describe("tierEligibilityRules schema (page safeParse behavior)", () => {
  it("safeParse returns success=false instead of throwing on malformed input", async () => {
    // The /admin/settings/fees page now uses safeParse so a single malformed
    // jsonb blob doesn't 500 the whole page. Assert the contract directly so
    // a future switch back to .parse(...) breaks this test.
    const { tierEligibilityRules } = await import("@playa-os/portal-data/contracts/tier-eligibility-rule");
    const result = tierEligibilityRules.safeParse([{ source: "garbage", field: 1 }]);
    expect(result.success).toBe(false);
    // .parse(...) would have thrown — safeParse must not.
    expect(() => tierEligibilityRules.safeParse("not even an array")).not.toThrow();
  });
});
