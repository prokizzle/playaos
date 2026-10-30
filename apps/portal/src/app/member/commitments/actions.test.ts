import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "member-1",
    userId: "member-1",
    clerkUserId: "clerk-member-1",
    clerkOrgId: "clerk-org-1",
    role: "member",
    email: "member@test.com",
  }),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberPayDues: vi.fn(),
    memberCommitments: vi.fn(),
  },
}));

// Drizzle mock helpers. The action chains:
//   db.select({...}).from(commitments).where(...) — single batched def lookup
//                                                   using `inArray(ids)`.
//   db.transaction(async (tx) => { tx.insert(memberCommitments).values(...).onConflictDoUpdate(...) })
// Tests stage the batched def-row response with `setDefRows`.
type SelectRow = Record<string, unknown>;
let mockDefRows: SelectRow[] = [];
const mockInsertValues = vi.fn();
const mockOnConflictDoUpdate = vi.fn();
const mockTransaction = vi.fn();
// Captures the `.where(...)` argument from the batched lookup so tests can
// assert the filter shape (orgId + year + isActive + inArray(ids)).
const mockSelectWhere = vi.fn();

function setDefRows(rows: SelectRow[]) {
  mockDefRows = rows;
}

vi.mock("@playa-os/db/client", () => {
  const tx = {
    insert: () => ({
      values: (insertArg: unknown) => {
        mockInsertValues(insertArg);
        return {
          onConflictDoUpdate: (conflictArg: unknown) => {
            mockOnConflictDoUpdate(conflictArg);
            return Promise.resolve(undefined);
          },
        };
      },
    }),
  };
  return {
    dbAdmin: {
      select: () => ({
        from: () => ({
          where: (whereArg: unknown) => {
            mockSelectWhere(whereArg);
            return Promise.resolve(mockDefRows);
          },
        }),
      }),
      transaction: (fn: (innerTx: typeof tx) => Promise<unknown>) => {
        mockTransaction(fn);
        return fn(tx);
      },
    },
  };
});

vi.mock("@playa-os/db/schema", () => ({
  commitments: {
    id: { name: "id" },
    orgId: { name: "orgId" },
    dataType: { name: "dataType" },
    minValue: { name: "minValue" },
    maxValue: { name: "maxValue" },
    isActive: { name: "isActive" },
    year: { name: "year" },
  },
  memberCommitments: {
    id: { name: "id" },
    orgId: { name: "orgId" },
    memberId: { name: "memberId" },
    eventId: { name: "eventId" },
    commitmentId: { name: "commitmentId" },
    value: { name: "value" },
    year: { name: "year" },
  },
}));

// `and` / `eq` / `inArray` collapse to identifiable structures so we can poke
// at the where clause shape without depending on drizzle-orm internals.
vi.mock("drizzle-orm", () => ({
  and: (...conds: unknown[]) => ({ __and: conds }),
  eq: (col: unknown, val: unknown) => ({ __eq: [col, val] }),
  inArray: (col: unknown, vals: unknown[]) => ({ __inArray: [col, vals] }),
  isNull: (col: unknown) => ({ __isNull: col }),
}));

import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { saveMemberCommitments } from "./actions";

function integerDef(id: string, opts: { minValue?: number | null; maxValue?: number | null } = {}) {
  return {
    id,
    dataType: "integer",
    minValue: opts.minValue ?? null,
    maxValue: opts.maxValue ?? null,
  };
}

function booleanDef(id: string) {
  return { id, dataType: "boolean", minValue: null, maxValue: null };
}

describe("saveMemberCommitments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setDefRows([]);
  });

  it("upserts every commitment value inside a transaction and invalidates cache", async () => {
    setDefRows([integerDef("commitment-int", { minValue: 0, maxValue: 10 }), booleanDef("commitment-bool")]);

    const result = await saveMemberCommitments({
      "commitment-int": 5,
      "commitment-bool": true,
    });

    expect(result).toEqual({ success: true });
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
    expect(mockInsertValues).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        orgId: "org-1",
        memberId: "member-1",
        commitmentId: "commitment-int",
        value: 5,
        year: new Date().getFullYear(),
      }),
    );
    expect(mockInsertValues).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        orgId: "org-1",
        memberId: "member-1",
        commitmentId: "commitment-bool",
        value: true,
      }),
    );
    expect(mockOnConflictDoUpdate).toHaveBeenCalledTimes(2);
    expect(mockOnConflictDoUpdate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        target: [{ name: "orgId" }, { name: "memberId" }, { name: "commitmentId" }, { name: "year" }],
        targetWhere: { __isNull: { name: "eventId" } },
        set: expect.objectContaining({ value: 5 }),
      }),
    );
    expect(invalidate.memberPayDues).toHaveBeenCalledTimes(1);
    expect(invalidate.memberCommitments).toHaveBeenCalledTimes(1);
    expect(logError).not.toHaveBeenCalled();
  });

  it("short-circuits on empty input without touching the DB", async () => {
    const result = await saveMemberCommitments({});

    expect(result).toEqual({ success: true });
    expect(mockSelectWhere).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects unknown commitmentId and writes nothing", async () => {
    setDefRows([]);

    const result = await saveMemberCommitments({ "ghost-commitment": 3 });

    expect(result).toEqual({ success: false, error: "Unknown commitment: ghost-commitment" });
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(invalidate.memberCommitments).not.toHaveBeenCalled();
  });

  it("rejects type-mismatched value and writes nothing", async () => {
    setDefRows([integerDef("commitment-int")]);

    const result = await saveMemberCommitments({ "commitment-int": true });

    expect(result.success).toBe(false);
    expect(result.error).toContain("must be an integer");
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects out-of-bounds integer (below min) and writes nothing", async () => {
    setDefRows([integerDef("commitment-int", { minValue: 1, maxValue: 5 })]);

    const result = await saveMemberCommitments({ "commitment-int": 0 });

    expect(result.success).toBe(false);
    expect(result.error).toContain(">= 1");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects out-of-bounds integer (above max) and writes nothing", async () => {
    setDefRows([integerDef("commitment-int", { minValue: 1, maxValue: 5 })]);

    const result = await saveMemberCommitments({ "commitment-int": 99 });

    expect(result.success).toBe(false);
    expect(result.error).toContain("<= 5");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects boolean type mismatch and writes nothing", async () => {
    setDefRows([booleanDef("commitment-bool")]);

    const result = await saveMemberCommitments({ "commitment-bool": 1 as unknown as boolean });

    expect(result.success).toBe(false);
    expect(result.error).toContain("must be a boolean");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("batches the commitment lookup — single SELECT covering all submitted ids, scoped to orgId + year", async () => {
    setDefRows([integerDef("commitment-int", { minValue: 0, maxValue: 10 }), booleanDef("commitment-bool")]);

    await saveMemberCommitments({ "commitment-int": 5, "commitment-bool": true });

    // One SELECT for both ids, not N.
    expect(mockSelectWhere).toHaveBeenCalledTimes(1);

    const lookupWhere = mockSelectWhere.mock.calls[0]?.[0] as {
      __and: Array<{ __eq?: [unknown, unknown]; __inArray?: [unknown, unknown[]] }>;
    };
    const eqValues = lookupWhere.__and.filter((c) => c.__eq).map((c) => c.__eq?.[1]);
    const inArrayValues = lookupWhere.__and.find((c) => c.__inArray)?.__inArray?.[1];

    expect(eqValues).toContain("org-1");
    expect(eqValues).toContain(true); // isActive
    expect(eqValues).toContain(new Date().getFullYear()); // year filter (F4)
    expect(inArrayValues).toEqual(["commitment-int", "commitment-bool"]);

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1", memberId: "member-1" }));
  });

  it("logs and returns generic error when the database throws", async () => {
    setDefRows([integerDef("commitment-int", { minValue: 0, maxValue: 10 })]);
    mockOnConflictDoUpdate.mockImplementationOnce(() => {
      throw new Error("connection refused");
    });

    const result = await saveMemberCommitments({ "commitment-int": 5 });

    expect(result).toEqual({ success: false, error: "Failed to save commitments" });
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "saveMemberCommitments" });
  });
});
