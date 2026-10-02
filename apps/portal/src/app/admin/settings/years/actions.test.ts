import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Tier 2 coverage (PLA-211): camp-year transitions are contract-gated and run on
 * `dbAdmin`. The contract helpers are stubbed so the action's own behaviour
 * (lookup → gate → write, and org scoping) is what the tests pin.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    campYearFindFirst: vi.fn(),
    executeArgs: [] as unknown[],
    updateWhere: [] as unknown[],
  };
  return {
    state,
    mockUpdateSet: vi.fn(() => ({ where: h.mockUpdateWhere })),
    mockUpdateWhere: vi.fn().mockResolvedValue(undefined),
    mockExecute: vi.fn((arg: unknown) => {
      state.executeArgs.push(arg);
      return Promise.resolve(undefined);
    }),
    mockRequireAdminContext: vi.fn(),
    mockSettingsYears: vi.fn(),
    mockAssertTransition: vi.fn(),
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  sql: Object.assign(
    (strings: readonly string[], ...values: unknown[]): Condition => ({ type: "sql", strings, values }),
    {
      raw: (v: string) => v,
    },
  ),
}));

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { campYears: { findFirst: (...a: unknown[]) => h.state.campYearFindFirst(...a) } },
    update: () => ({ set: h.mockUpdateSet }),
    execute: h.mockExecute,
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-data/contracts", () => ({
  assertValidCampYearTransition: h.mockAssertTransition,
  requires: (cond: boolean, msg: string) => {
    if (!cond) throw new Error(msg);
  },
}));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { settingsYears: h.mockSettingsYears } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { beginNewYear, finalizeYear, saveLessonsLearned } from "./actions";

/** True when the condition tree contains exactly `eq(left, right)` — proves the
 *  value is bound to the intended COLUMN, not merely present somewhere. */
function hasEq(condition: unknown, left: string, right: unknown): boolean {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return false;
  if (c.type === "and") return (c.conditions ?? []).some((sub) => hasEq(sub, left, right));
  return c.type === "eq" && c.left === left && c.right === right;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.state.executeArgs.length = 0;
  h.state.updateWhere.length = 0;
  h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  h.mockUpdateSet.mockReturnValue({ where: h.mockUpdateWhere });
  h.mockUpdateWhere.mockResolvedValue(undefined);
  h.state.campYearFindFirst.mockResolvedValue({ status: "active" });
});

describe("finalizeYear", () => {
  it("looks the year up org-scoped, runs the contract, and finalizes", async () => {
    const result = await finalizeYear(2026);

    expect(result.success).toBe(true);
    expect(
      hasEq((h.state.campYearFindFirst.mock.calls[0][0] as { where: unknown }).where, "campYears.year", 2026),
    ).toBe(true);
    expect(
      hasEq((h.state.campYearFindFirst.mock.calls[0][0] as { where: unknown }).where, "campYears.orgId", "org-1"),
    ).toBe(true);
    // The contract must be asked to validate active → finalized (a no-op mock
    // would otherwise hide a wrong target).
    expect(h.mockAssertTransition).toHaveBeenCalledWith("active", "finalized");
    expect(h.mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "finalized" }));
    expect(hasEq(h.mockUpdateWhere.mock.calls[0][0], "campYears.year", 2026)).toBe(true);
    expect(hasEq(h.mockUpdateWhere.mock.calls[0][0], "campYears.orgId", "org-1")).toBe(true);
    expect(h.mockSettingsYears).toHaveBeenCalledOnce();
  });

  it("surfaces an invalid transition from the contract", async () => {
    h.mockAssertTransition.mockImplementationOnce(() => {
      throw new Error("Invalid camp year transition");
    });

    const result = await finalizeYear(2026);

    expect(result.success).toBe(false);
    expect(h.mockUpdateSet).not.toHaveBeenCalled();
  });

  it("fails when the year does not exist", async () => {
    h.state.campYearFindFirst.mockResolvedValue(null);
    const result = await finalizeYear(2026);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
  });
});

describe("beginNewYear", () => {
  it("rolls over once the source year is finalized", async () => {
    // NOTE: rollover_year itself is NOT org-scoped (a pre-existing RPC predating
    // the (year, org_id) composite PK) — tracked in PLA-1295. The action scopes
    // the finalized-status lookup, but the RPC still needs a migration.
    h.state.campYearFindFirst.mockResolvedValue({ status: "finalized" });

    const result = await beginNewYear(2026);

    expect(result.success).toBe(true);
    expect(h.mockExecute).toHaveBeenCalledOnce();
    // The RPC must roll over this year into the next, not an arbitrary pair.
    expect((h.state.executeArgs[0] as { values: unknown[] }).values).toEqual([2026, 2027]);
    expect(h.mockSettingsYears).toHaveBeenCalledOnce();
  });

  it("refuses to roll over a year that is not finalized", async () => {
    h.state.campYearFindFirst.mockResolvedValue({ status: "active" });

    const result = await beginNewYear(2026);

    expect(result.success).toBe(false);
    expect(h.mockExecute).not.toHaveBeenCalled();
  });
});

describe("saveLessonsLearned", () => {
  it("scopes the write to the year AND the session org", async () => {
    const result = await saveLessonsLearned(2026, "More shade");

    expect(result.success).toBe(true);
    expect(h.mockUpdateSet).toHaveBeenCalledWith({ lessonsLearned: "More shade" });
    expect(hasEq(h.mockUpdateWhere.mock.calls[0][0], "campYears.year", 2026)).toBe(true);
    expect(hasEq(h.mockUpdateWhere.mock.calls[0][0], "campYears.orgId", "org-1")).toBe(true);
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await saveLessonsLearned(2026, "x");
    expect(result.success).toBe(false);
    expect(h.mockUpdateSet).not.toHaveBeenCalled();
  });
});
