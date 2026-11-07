import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@playa-os/portal-auth/roles", () => ({
  hasAdminRole: mockHasAdminRole,
}));

// The rendered scope a form was bound to. Event A unless a test says otherwise.
const EVENT_A = { kind: "event" as const, event: { id: "event-a", name: "Event A" }, year: 2026 };
const ANNUAL_2026 = { kind: "annual" as const, year: 2026 };
const { mockResolveRenderedEventScope, mockGetRequestEventScope } = vi.hoisted(() => ({
  mockResolveRenderedEventScope: vi.fn(),
  mockGetRequestEventScope: vi.fn(),
}));
vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: mockResolveRenderedEventScope,
  getRequestEventScope: mockGetRequestEventScope,
}));

// Real predicates, spied so tests can assert which scope each query used.
vi.mock("./fee-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./fee-scope")>();
  return { ...actual, feeTierScope: vi.fn(actual.feeTierScope) };
});
vi.mock("@playa-os/portal-data/dues/definition-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/dues/definition-scope")>();
  return { ...actual, definitionScope: vi.fn(actual.definitionScope) };
});

// Drizzle mock helpers
const mockInsertValues = vi.fn();
const mockUpdateWhere = vi.fn();
const mockUpdateReturning = vi.fn();
const mockDeleteReturning = vi.fn();
const mockSelectWhere = vi.fn();
// FIFO queue of results for the chained `dbAdmin.select().from().where().limit()` —
// deleteFeeTier issues three such selects (duesPayments, feeAssignments,
// pricingWindows) in parallel.
const mockSelectQueue: Array<
  Array<{ id?: string; name?: string; eventId?: string | null; countsForTierEligibility?: boolean }>
> = [];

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
        where: (...args: unknown[]) => {
          mockSelectWhere(...args);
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
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    settingsFees: vi.fn(),
    memberPayDues: vi.fn(),
  },
}));

import { addOns, commitments } from "@playa-os/db/schema";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { definitionScope } from "@playa-os/portal-data/dues/definition-scope";
import { invalidate } from "@playa-os/portal-infra/cache";
import { EventReadOnlyError, ForbiddenError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import {
  createFeeTier,
  createRvFeeTier,
  deleteFeeTier,
  setFeeTierActive,
  updateFeeTier,
  updateTierEligibilityRules,
} from "./actions";
import { feeTierScope } from "./fee-scope";

const FINANCE_ERROR_MESSAGE = "Finance role required.";
const ACTOR = { orgId: "org-1", profileId: "admin-user", role: "admin" };
const TOKEN_A = "event-a";

beforeEach(() => {
  mockResolveRenderedEventScope.mockReset();
  mockResolveRenderedEventScope.mockResolvedValue(EVENT_A);
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * True when the drizzle condition `where` contains `needle` (the exact SQL object), at any depth.
 * `and(...)` nests its conditions in `queryChunks`, so walk them.
 */
function sqlContains(where: unknown, needle: unknown): boolean {
  if (where === needle) return true;
  const chunks = (where as { queryChunks?: unknown[] } | null)?.queryChunks;
  return Array.isArray(chunks) && chunks.some((chunk) => sqlContains(chunk, needle));
}

/** Asserts the where clause the DB mock received carries the rendered scope's fee-tier predicate. */
function expectWhereScopedToRenderedScope(whereMock: ReturnType<typeof vi.fn>) {
  const scopePredicate = vi.mocked(feeTierScope).mock.results[0]?.value;
  expect(scopePredicate).toBeDefined();
  const where = whereMock.mock.calls[0]?.[0];
  expect(sqlContains(where, scopePredicate)).toBe(true);
}

function tierForm(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

describe("updateFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockUpdateReturning.mockReset();
    mockUpdateReturning.mockResolvedValue([{ id: "tier-1" }]);
  });

  it("updates fee tier in the rendered scope and invalidates cache (admin + member)", async () => {
    const formData = new FormData();
    formData.set("display_name", "Standard");
    formData.set("amount", "500");

    await updateFeeTier(TOKEN_A, "tier-1", formData);

    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(ACTOR, TOKEN_A, "manage");
    expect(feeTierScope).toHaveBeenCalledWith(EVENT_A);
    expect(mockUpdateReturning).toHaveBeenCalled();
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("refuses a tier outside the rendered scope (event B's tier from an A form)", async () => {
    // The scoped where clause matches nothing for B's tier.
    mockUpdateReturning.mockResolvedValueOnce([]);

    await updateFeeTier(TOKEN_A, "tier-of-event-b", tierForm({ display_name: "B", amount: "1" }));

    expect(feeTierScope).toHaveBeenCalledWith(EVENT_A);
    expectWhereScopedToRenderedScope(mockUpdateReturning);
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: "Tier not found." }), {
      action: "updateFeeTier",
    });
  });

  it("refuses a scope token that no longer authorizes and does not write", async () => {
    mockResolveRenderedEventScope.mockRejectedValueOnce(new ForbiddenError("Event is not available"));

    await updateFeeTier("event-gone", "tier-1", tierForm({ display_name: "S", amount: "1" }));

    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockUpdateReturning.mockRejectedValueOnce(new Error("DB error"));

    const formData = new FormData();
    formData.set("display_name", "Standard");
    formData.set("amount", "500");

    await updateFeeTier(TOKEN_A, "tier-1", formData);

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "updateFeeTier" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const formData = new FormData();
    formData.set("display_name", "Standard");
    formData.set("amount", "500");

    await updateFeeTier(TOKEN_A, "tier-1", formData);

    expect(mockUpdateReturning).not.toHaveBeenCalled();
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

  it("creates the tier for the rendered event A, even when the current selection is B", async () => {
    // The cookie/selection would resolve to B; the action must never read it.
    mockGetRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "event-b" }, year: 2027 });

    await createFeeTier(TOKEN_A, tierForm({ name: "standard", display_name: "Standard", amount: "750" }));

    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(ACTOR, TOKEN_A, "manage");
    expect(mockGetRequestEventScope).not.toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "standard",
        displayName: "Standard",
        amount: "750",
        eventId: "event-a",
        year: 2026,
        guideline: null,
        description: null,
        orgId: "org-1",
      }),
    );
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("annual create uses the configured active year from the scope, not the clock (January next year)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
    mockResolveRenderedEventScope.mockResolvedValue(ANNUAL_2026);

    await createFeeTier("annual:2026", tierForm({ name: "standard", display_name: "Standard", amount: "750" }));

    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(ACTOR, "annual:2026", "manage");
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ year: 2026, eventId: null }));
  });

  it("refuses a missing scope token and does not insert", async () => {
    mockResolveRenderedEventScope.mockRejectedValueOnce(new ForbiddenError("Missing event scope"));

    await createFeeTier(undefined, tierForm({ name: "standard", display_name: "Standard", amount: "750" }));

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("Insert failed");
    });

    const formData = new FormData();
    formData.set("name", "standard");
    formData.set("display_name", "Standard");
    formData.set("amount", "750");

    await createFeeTier(TOKEN_A, formData);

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

    await createFeeTier(TOKEN_A, formData);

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

    await createFeeTier(TOKEN_A, formData);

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

    await createFeeTier(TOKEN_A, formData);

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
  });

  it("inserts an RV tier with rv_ prefix and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("name", "30amp");
    formData.set("display_name", "30-Amp RV Hookup");
    formData.set("amount", "200");

    await createRvFeeTier(TOKEN_A, formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "rv_30amp",
        displayName: "30-Amp RV Hookup",
        amount: "200",
        eventId: "event-a",
        year: 2026,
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

    await createRvFeeTier(TOKEN_A, formData);

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ name: "rv_50amp" }));
  });

  it("rejects when suffix is empty (bare rv_ input) and does not insert", async () => {
    const formData = new FormData();
    formData.set("name", "rv_");
    formData.set("display_name", "RV");
    formData.set("amount", "100");

    await createRvFeeTier(TOKEN_A, formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalled();
  });

  it("rejects negative amounts and does not insert", async () => {
    const formData = new FormData();
    formData.set("name", "30amp");
    formData.set("display_name", "30-Amp RV");
    formData.set("amount", "-50");

    await createRvFeeTier(TOKEN_A, formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalled();
  });

  it("refuses when caller lacks finance role and does not insert", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const formData = new FormData();
    formData.set("name", "30amp");
    formData.set("display_name", "30-Amp RV");
    formData.set("amount", "200");

    await createRvFeeTier(TOKEN_A, formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "createRvFeeTier",
    });
  });

  it("annual RV create uses the scope's configured year, not the clock (January next year)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
    mockResolveRenderedEventScope.mockResolvedValue(ANNUAL_2026);

    await createRvFeeTier("annual:2026", tierForm({ name: "30amp", display_name: "30-Amp RV", amount: "200" }));

    expect(mockGetRequestEventScope).not.toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ name: "rv_30amp", year: 2026, eventId: null }),
    );
  });

  it("refuses when the rendered scope is no longer current and does not insert", async () => {
    mockResolveRenderedEventScope.mockRejectedValueOnce(new ForbiddenError("Event scope is no longer current"));

    await createRvFeeTier("annual:2025", tierForm({ name: "30amp", display_name: "30-Amp RV", amount: "200" }));

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: "Event scope is no longer current" }), {
      action: "createRvFeeTier",
    });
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

    await deleteFeeTier(TOKEN_A, "tier-1");

    expect(feeTierScope).toHaveBeenCalledWith(EVENT_A);
    expect(mockDeleteReturning).toHaveBeenCalled();
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org, other event's tier, or missing)", async () => {
    mockSelectQueue.push([], [], []);
    mockDeleteReturning.mockResolvedValueOnce([]);

    await deleteFeeTier(TOKEN_A, "tier-of-event-b");

    expect(feeTierScope).toHaveBeenCalledWith(EVENT_A);
    expectWhereScopedToRenderedScope(mockDeleteReturning);
    // No invalidation when no rows were touched
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    // ValidationError surfaced via withErrorHandling → logError captures it
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "deleteFeeTier" });
  });

  it("captures exception on DB error and does not invalidate cache", async () => {
    mockSelectQueue.push([], [], []);
    mockDeleteReturning.mockRejectedValueOnce(new Error("DB down"));

    await deleteFeeTier(TOKEN_A, "tier-1");

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "deleteFeeTier" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("refuses delete when the tier is referenced by a dues_payments row", async () => {
    // duesPayments returns a referencing row; feeAssignments and pricingWindows empty
    mockSelectQueue.push([{ id: "payment-1" }], [], []);

    await deleteFeeTier(TOKEN_A, "tier-in-use");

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

    await deleteFeeTier(TOKEN_A, "tier-in-use");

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

    await deleteFeeTier(TOKEN_A, "tier-in-use");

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

    await deleteFeeTier(TOKEN_A, "tier-1");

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

    await setFeeTierActive(TOKEN_A, "tier-1", false);

    expect(feeTierScope).toHaveBeenCalledWith(EVENT_A);
    expect(mockUpdateReturning).toHaveBeenCalled();
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    await setFeeTierActive(TOKEN_A, "tier-of-event-b", true);

    expect(feeTierScope).toHaveBeenCalledWith(EVENT_A);
    expectWhereScopedToRenderedScope(mockUpdateReturning);
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "setFeeTierActive" });
  });

  it("captures exception on DB error and does not invalidate cache", async () => {
    mockUpdateReturning.mockRejectedValueOnce(new Error("DB down"));

    await setFeeTierActive(TOKEN_A, "tier-1", true);

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "setFeeTierActive" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await setFeeTierActive(TOKEN_A, "tier-1", true);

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
      [{ id: "tier-1" }],
      [{ name: "shifts_pledged" }],
      [{ id: ADDON_UUID, name: "bike", eventId: "event-a", countsForTierEligibility: true }],
    );
    const rules = [
      { source: "commitment", field: "shifts_pledged", op: ">=", value: 2 },
      { source: "add_on", op: "purchased", addOnId: ADDON_UUID },
    ];

    const result = await updateTierEligibilityRules(TOKEN_A, "tier-1", JSON.stringify(rules));

    expect(result.success).toBe(true);
    // Definitions come from A plus reusable rows, never B's.
    expect(definitionScope).toHaveBeenCalledWith(commitments, { eventId: "event-a", year: 2026 });
    expect(definitionScope).toHaveBeenCalledWith(addOns, { eventId: "event-a", year: 2026 });
    expect(feeTierScope).toHaveBeenCalledWith(EVENT_A);
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("rejects invalid JSON without writing", async () => {
    const result = await updateTierEligibilityRules(TOKEN_A, "tier-1", "not-json");

    expect(result.success).toBe(false);
    expect(result.error).toBe("Invalid JSON payload.");
    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
  });

  it("rejects a rule that fails Zod validation", async () => {
    // Bad op for profile source
    const result = await updateTierEligibilityRules(
      TOKEN_A,
      "tier-1",
      JSON.stringify([{ source: "profile", field: "transportMode", op: "bogus", value: "x" }]),
    );

    expect(result.success).toBe(false);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("uses the annual year's definitions on the annual path", async () => {
    mockResolveRenderedEventScope.mockResolvedValue(ANNUAL_2026);
    mockSelectQueue.push([{ id: "tier-1" }], [{ name: "shifts_pledged" }]);

    const result = await updateTierEligibilityRules(
      "annual:2026",
      "tier-1",
      JSON.stringify([{ source: "commitment", field: "shifts_pledged", op: ">=", value: 2 }]),
    );

    expect(result.success).toBe(true);
    expect(definitionScope).toHaveBeenCalledWith(commitments, { eventId: null, year: 2026 });
  });

  it("rejects a reusable add-on shadowed by an event-owned add-on of the same name", async () => {
    const EVENT_ADDON = "22222222-2222-4222-8222-222222222222";
    mockSelectQueue.push(
      [{ id: "tier-1" }],
      [
        { id: ADDON_UUID, name: "bike", eventId: null, countsForTierEligibility: true },
        { id: EVENT_ADDON, name: "bike", eventId: "event-a", countsForTierEligibility: true },
      ],
    );

    const result = await updateTierEligibilityRules(
      TOKEN_A,
      "tier-1",
      JSON.stringify([{ source: "add_on", op: "purchased", addOnId: ADDON_UUID }]),
    );

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Unknown add-on/);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects when the tier is in another org or outside the rendered scope", async () => {
    mockSelectQueue.push([]); // tier lookup returns nothing
    const result = await updateTierEligibilityRules(TOKEN_A, "tier-of-event-b", JSON.stringify([]));

    expect(result.success).toBe(false);
    expect(result.error).toBe("Tier not found.");
    expect(sqlContains(mockSelectWhere.mock.calls[0]?.[0], vi.mocked(feeTierScope).mock.results[0]?.value)).toBe(true);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects when a commitment field is not defined for this org+year", async () => {
    mockSelectQueue.push(
      [{ id: "tier-1" }],
      [], // commitments lookup → nothing matches
    );
    const result = await updateTierEligibilityRules(
      TOKEN_A,
      "tier-1",
      JSON.stringify([{ source: "commitment", field: "unknown_thing", op: "eq", value: 1 }]),
    );

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Unknown commitment/);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects when an add-on id is not defined for this org+year", async () => {
    mockSelectQueue.push(
      [{ id: "tier-1" }],
      [], // add-ons lookup → nothing matches
    );
    const result = await updateTierEligibilityRules(
      TOKEN_A,
      "tier-1",
      JSON.stringify([{ source: "add_on", op: "purchased", addOnId: ADDON_UUID }]),
    );

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Unknown add-on/);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("refuses when caller lacks finance role", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const result = await updateTierEligibilityRules(TOKEN_A, "tier-1", JSON.stringify([]));

    expect(result.success).toBe(false);
    expect(result.error).toBe(FINANCE_ERROR_MESSAGE);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects an add-on reference that is not flagged counts_for_tier_eligibility", async () => {
    // The action's add-on lookup filters by counts_for_tier_eligibility=true.
    // An add-on that exists but lacks the flag is reported as Unknown — we
    // simulate that by returning no rows from the filtered lookup.
    mockSelectQueue.push(
      [{ id: "tier-1" }],
      [], // filtered add-on lookup returns nothing
    );
    const result = await updateTierEligibilityRules(
      TOKEN_A,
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
      TOKEN_A,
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

describe("finance delegates (role member + adminRoles finance)", () => {
  const ADMIN_CTX = {
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  };
  const MEMBER_CTX = { ...ADMIN_CTX, profileId: "delegate-1", userId: "delegate-1", role: "member" };

  beforeEach(async () => {
    vi.clearAllMocks();
    const { requireAdminContext } = await import("@playa-os/portal-auth/context");
    vi.mocked(requireAdminContext).mockReset();
    vi.mocked(requireAdminContext).mockResolvedValue(MEMBER_CTX as never);
    vi.mocked(hasAdminRole).mockReset();
    mockInsertValues.mockReturnValue(undefined);
    mockUpdateReturning.mockReset();
    mockUpdateReturning.mockResolvedValue([{ id: "tier-1" }]);
  });

  afterEach(async () => {
    const { requireAdminContext } = await import("@playa-os/portal-auth/context");
    vi.mocked(requireAdminContext).mockReset();
    vi.mocked(requireAdminContext).mockResolvedValue(ADMIN_CTX as never);
    vi.mocked(hasAdminRole).mockReset();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
  });

  it("scopes a finance delegate as admin of their own org and creates the tier", async () => {
    vi.mocked(hasAdminRole).mockResolvedValue(true);

    const result = await createFeeTier(
      TOKEN_A,
      tierForm({ name: "standard", display_name: "Standard", amount: "750" }),
    );

    expect(result.success).toBe(true);
    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "delegate-1", role: "admin" },
      TOKEN_A,
      "manage",
    );
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-a", orgId: "org-1" }));
    expect(invalidate.settingsFees).toHaveBeenCalled();
  });

  it("lets a finance delegate update a tier in the rendered scope", async () => {
    vi.mocked(hasAdminRole).mockResolvedValue(true);

    const result = await updateFeeTier(TOKEN_A, "tier-1", tierForm({ display_name: "Standard", amount: "500" }));

    expect(result.success).toBe(true);
    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "delegate-1", role: "admin" },
      TOKEN_A,
      "manage",
    );
    expect(mockUpdateReturning).toHaveBeenCalled();
  });

  it("denies a plain member before resolving scope and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValue(false);

    const result = await createFeeTier(
      TOKEN_A,
      tierForm({ name: "standard", display_name: "Standard", amount: "750" }),
    );

    expect(result.success).toBe(false);
    expect(mockResolveRenderedEventScope).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "createFeeTier",
    });
  });

  it("denies a plain member updating a tier and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValue(false);

    const result = await updateFeeTier(TOKEN_A, "tier-1", tierForm({ display_name: "Standard", amount: "500" }));

    expect(result.success).toBe(false);
    expect(mockResolveRenderedEventScope).not.toHaveBeenCalled();
    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });
});

describe("fee tier writes on an archived event (ADR-132 read-only)", () => {
  const ARCHIVED_MESSAGE = "This event is archived and read-only";

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockReset();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockSelectQueue.length = 0;
    mockInsertValues.mockReset();
    mockUpdateWhere.mockReset();
    mockUpdateReturning.mockReset();
    mockDeleteReturning.mockReset();
    mockSelectWhere.mockReset();
    // The rendered event was archived after the page rendered: the resolver refuses the write.
    mockResolveRenderedEventScope.mockReset();
    mockResolveRenderedEventScope.mockRejectedValue(new EventReadOnlyError());
  });

  const writes: ReadonlyArray<readonly [string, () => Promise<{ success: boolean; error?: string; code?: string }>]> = [
    ["createFeeTier", () => createFeeTier(TOKEN_A, tierForm({ name: "standard", display_name: "S", amount: "1" }))],
    ["createRvFeeTier", () => createRvFeeTier(TOKEN_A, tierForm({ name: "rv_big", display_name: "R", amount: "1" }))],
    ["updateFeeTier", () => updateFeeTier(TOKEN_A, "tier-1", tierForm({ display_name: "S", amount: "1" }))],
    ["deleteFeeTier", () => deleteFeeTier(TOKEN_A, "tier-1")],
    ["setFeeTierActive", () => setFeeTierActive(TOKEN_A, "tier-1", false)],
    ["updateTierEligibilityRules", () => updateTierEligibilityRules(TOKEN_A, "tier-1", "[]")],
  ];

  it.each(writes)("%s refuses with the read-only message and writes nothing", async (_name, run) => {
    const result = await run();

    expect(result.success).toBe(false);
    expect(result.error).toBe(ARCHIVED_MESSAGE);
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(mockSelectWhere).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("returns the EVENT_READ_ONLY code from a Result-returning action", async () => {
    const result = await createFeeTier(TOKEN_A, tierForm({ name: "standard", display_name: "S", amount: "1" }));

    expect(result).toEqual({ success: false, error: ARCHIVED_MESSAGE, code: "EVENT_READ_ONLY" });
  });

  it.each(writes)("%s re-authorizes the rendered scope for a write (default access)", async (_name, run) => {
    await run();

    // Exactly (actor, token, operation): no options object, so access defaults to "write".
    expect(mockResolveRenderedEventScope).toHaveBeenCalledTimes(1);
    expect(mockResolveRenderedEventScope.mock.calls[0]).toEqual([ACTOR, TOKEN_A, "manage"]);
  });
});
