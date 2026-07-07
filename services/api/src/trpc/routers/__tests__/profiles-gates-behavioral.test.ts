/**
 * PLA-421: behavioral tests for plan-limit gate wiring in the tRPC profiles router.
 *
 * Calls router procedures directly via createCaller() with a stub ctx/db to verify:
 *   - checkPlanLimit is called (or skipped) under the exact gate conditions
 *   - PlanLimitError inside gates translates to TRPCError(FORBIDDEN)
 *   - No write side-effects occur when a gate rejects (invite path)
 */

import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

// ── Hoisted mocks — set up before vi.mock factories run ────────────────────

const { MockPlanLimitError, mockRunWithCapGate, mockRunWithOrgLock, mockCheckPlanLimit } = vi.hoisted(() => {
  class MockPlanLimitError extends Error {
    readonly code = "PLAN_LIMIT" as const;
    readonly limitName: string;
    readonly currentCount: number;
    readonly maxAllowed: number;
    readonly planName: string;
    readonly extra: object;
    constructor(d: { limitName: string; currentCount: number; maxAllowed: number; planName: string }) {
      super(`Plan limit exceeded: ${d.limitName}`);
      this.name = "PlanLimitError";
      this.limitName = d.limitName;
      this.currentCount = d.currentCount;
      this.maxAllowed = d.maxAllowed;
      this.planName = d.planName;
      this.extra = d;
    }
  }
  return {
    MockPlanLimitError,
    mockRunWithCapGate: vi.fn(),
    mockRunWithOrgLock: vi.fn(),
    mockCheckPlanLimit: vi.fn(),
  };
});

// Provide PlanLimitError as the same class used in profiles.ts so instanceof checks pass.
vi.mock("@playa-os/db", () => ({
  PlanLimitError: MockPlanLimitError,
  runWithCapGate: mockRunWithCapGate,
  runWithOrgLock: mockRunWithOrgLock,
  checkPlanLimit: mockCheckPlanLimit,
  statusCountsAgainstMemberCap: (status: string) => ["approved", "active"].includes(status),
  statusCountsAgainstAdminCap: (status: string) => ["approved", "active"].includes(status),
  // Stub schema table symbols — values are only passed to mocked query builders
  profiles: {},
  applications: {},
  memberCampYears: {},
  profileEditLogs: {},
  shiftSignups: {},
}));

// Stub drizzle-orm builders so eq/and/etc. don't throw on undefined stub columns.
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    eq: vi.fn(),
    and: vi.fn(),
    or: vi.fn(),
    ne: vi.fn(),
    ilike: vi.fn(),
    desc: vi.fn(),
    count: vi.fn(),
    inArray: vi.fn(),
    sql: actual.sql,
  };
});

// ── Import after mocks are registered ─────────────────────────────────────

import type { Tx } from "@playa-os/db";

import type { TRPCContext } from "../../context";
import { profilesRouter } from "../profiles";

// ── Shared mock db infrastructure ──────────────────────────────────────────

// Leaf query result mock — configured per test via mockResolvedValueOnce.
const mockSelectLimit = vi.fn();
const mockUpdateWhere = vi.fn();
const mockInsertValues = vi.fn();
const mockInsertOnConflict = vi.fn();

function makeQueryChain() {
  return {
    query: {
      profiles: {
        findFirst: vi.fn().mockResolvedValue({ role: "admin" }),
      },
    },
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({ limit: mockSelectLimit })),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({ where: mockUpdateWhere })),
    })),
    insert: vi.fn(() => ({
      values: mockInsertValues,
    })),
  };
}

function makeMockTx(): Tx {
  return makeQueryChain() as unknown as Tx;
}

const mockDb = makeQueryChain();

// ── Test fixtures ──────────────────────────────────────────────────────────

const ORG_ID = "org-1";
const PROFILE_ID = "profile-42";

function makeAdminCtx(): TRPCContext {
  return {
    dbAdmin: mockDb as unknown as TRPCContext["dbAdmin"],
    user: { sub: "user-1", email: "admin@test.com", role: "admin", profileId: "caller-1" },
    orgId: ORG_ID,
    profileId: "caller-1",
  };
}

function makeCaller(ctx: TRPCContext = makeAdminCtx()) {
  return profilesRouter.createCaller(ctx);
}

function planLimitError(limitName = "admins") {
  return new MockPlanLimitError({ limitName, currentCount: 5, maxAllowed: 5, planName: "free" });
}

// Returns the limit-name argument from each checkPlanLimit call in order.
function checkedLimitNames() {
  return mockCheckPlanLimit.mock.calls.map((args) => args[1] as string);
}

// ── Setup ──────────────────────────────────────────────────────────────────

let mockTx: Tx;
let consoleErrorSpy: MockInstance;

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
  mockTx = makeMockTx();

  // Suppress mapPlanLimitError console output so overflow tests don't pollute CI logs.
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

  // Default pass-through: invoke the action with a stub tx.
  mockRunWithOrgLock.mockImplementation(async (_orgId: string, action: (tx: Tx) => Promise<unknown>) => action(mockTx));
  mockRunWithCapGate.mockImplementation(
    async (_orgId: string, _limitNames: unknown, action: (tx: Tx) => Promise<unknown>) => action(mockTx),
  );
  mockCheckPlanLimit.mockResolvedValue(undefined);
  mockSelectLimit.mockResolvedValue([]);
  mockUpdateWhere.mockResolvedValue(undefined);
  mockInsertValues.mockReturnValue({ onConflictDoNothing: mockInsertOnConflict });
  mockInsertOnConflict.mockResolvedValue(undefined);
});

// ══════════════════════════════════════════════════════════════════════════
// updateRole
// ══════════════════════════════════════════════════════════════════════════

describe("profilesRouter.updateRole — plan-limit gate", () => {
  it("checks admin cap when promoting a counted-status member to admin", async () => {
    mockSelectLimit.mockResolvedValueOnce([{ role: "member", status: "active" }]);

    await makeCaller().updateRole({ profileId: PROFILE_ID, role: "admin" });

    expect(mockRunWithOrgLock).toHaveBeenCalledWith(ORG_ID, expect.any(Function));
    expect(mockCheckPlanLimit).toHaveBeenCalledTimes(1);
    expect(checkedLimitNames()).toEqual(["admins"]);
    expect(mockCheckPlanLimit).toHaveBeenCalledWith(ORG_ID, "admins", mockTx);
  });

  it("checks admin cap when promoting a counted-status member to super_admin", async () => {
    mockSelectLimit.mockResolvedValueOnce([{ role: "member", status: "approved" }]);

    await makeCaller().updateRole({ profileId: PROFILE_ID, role: "super_admin" });

    expect(mockCheckPlanLimit).toHaveBeenCalledTimes(1);
    expect(checkedLimitNames()).toEqual(["admins"]);
    expect(mockCheckPlanLimit).toHaveBeenCalledWith(ORG_ID, "admins", mockTx);
  });

  it.each([
    ["admin", "super_admin"],
    ["super_admin", "admin"],
  ] as const)("skips admin cap when swapping within admin tier (%s → %s)", async (currentRole, targetRole) => {
    mockSelectLimit.mockResolvedValueOnce([{ role: currentRole, status: "active" }]);

    await makeCaller().updateRole({ profileId: PROFILE_ID, role: targetRole });

    expect(mockCheckPlanLimit).not.toHaveBeenCalled();
  });

  it("skips admin cap when promoting a non-counted-status member to admin", async () => {
    // "pending" status doesn't count against the admin cap — gate must be skipped.
    mockSelectLimit.mockResolvedValueOnce([{ role: "member", status: "pending" }]);

    await makeCaller().updateRole({ profileId: PROFILE_ID, role: "admin" });

    expect(mockCheckPlanLimit).not.toHaveBeenCalled();
  });

  it("skips the org lock entirely when demoting to a non-admin role", async () => {
    // Non-admin target path uses ctx.dbAdmin directly, no lock.
    mockSelectLimit.mockResolvedValueOnce([{ id: PROFILE_ID }]);

    await makeCaller().updateRole({ profileId: PROFILE_ID, role: "member" });

    expect(mockRunWithOrgLock).not.toHaveBeenCalled();
  });

  it("translates admin cap overflow to TRPCError FORBIDDEN", async () => {
    mockSelectLimit.mockResolvedValueOnce([{ role: "member", status: "active" }]);
    mockCheckPlanLimit.mockRejectedValueOnce(planLimitError("admins"));

    await expect(makeCaller().updateRole({ profileId: PROFILE_ID, role: "admin" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("surfaces NotFoundError when profile doesn't exist before the cap check can fire", async () => {
    // tx.select returns [] → NotFoundError is thrown before checkPlanLimit.
    mockSelectLimit.mockResolvedValueOnce([]);

    await expect(makeCaller().updateRole({ profileId: PROFILE_ID, role: "admin" })).rejects.toMatchObject({
      message: expect.stringContaining(PROFILE_ID),
    });
    expect(mockCheckPlanLimit).not.toHaveBeenCalled();
  });
});

// ══════════════════════════════════════════════════════════════════════════
// updateStatus
// ══════════════════════════════════════════════════════════════════════════

describe("profilesRouter.updateStatus — plan-limit gate", () => {
  it("checks members cap when transitioning a member into a counted status", async () => {
    // pending (not counted) → approved (counted): member cap must fire, admin cap must not.
    mockSelectLimit.mockResolvedValueOnce([{ role: "member", status: "pending" }]);

    await makeCaller().updateStatus({ profileId: PROFILE_ID, status: "approved" });

    expect(mockRunWithOrgLock).toHaveBeenCalledWith(ORG_ID, expect.any(Function));
    expect(mockCheckPlanLimit).toHaveBeenCalledTimes(1);
    expect(checkedLimitNames()).toEqual(["members"]);
    expect(mockCheckPlanLimit).toHaveBeenCalledWith(ORG_ID, "members", mockTx);
  });

  it("checks both members and admin caps when an admin-role profile enters a counted status", async () => {
    // pending admin (neither cap counted) → approved: both caps must fire, no others.
    mockSelectLimit.mockResolvedValueOnce([{ role: "admin", status: "pending" }]);

    await makeCaller().updateStatus({ profileId: PROFILE_ID, status: "approved" });

    expect(mockCheckPlanLimit).toHaveBeenCalledTimes(2);
    expect(new Set(checkedLimitNames())).toEqual(new Set(["members", "admins"]));
    expect(mockCheckPlanLimit).toHaveBeenCalledWith(ORG_ID, "members", mockTx);
    expect(mockCheckPlanLimit).toHaveBeenCalledWith(ORG_ID, "admins", mockTx);
  });

  it("skips members cap when transitioning between two counted statuses (no net increase)", async () => {
    // approved (counted) → active (counted): member count doesn't change — no cap check at all.
    mockSelectLimit.mockResolvedValueOnce([{ role: "member", status: "approved" }]);

    await makeCaller().updateStatus({ profileId: PROFILE_ID, status: "active" });

    expect(mockRunWithOrgLock).toHaveBeenCalled();
    expect(mockCheckPlanLimit).not.toHaveBeenCalled();
  });

  it("skips the org lock entirely when target status does not count", async () => {
    // active → inactive: non-counted target, no lock needed.
    mockSelectLimit.mockResolvedValueOnce([{ role: "member", status: "active" }]);

    await makeCaller().updateStatus({ profileId: PROFILE_ID, status: "inactive" });

    expect(mockRunWithOrgLock).not.toHaveBeenCalled();
  });

  it("translates member cap overflow to TRPCError FORBIDDEN", async () => {
    mockSelectLimit.mockResolvedValueOnce([{ role: "member", status: "pending" }]);
    mockCheckPlanLimit.mockRejectedValueOnce(planLimitError("members"));

    await expect(makeCaller().updateStatus({ profileId: PROFILE_ID, status: "approved" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });
});

// ══════════════════════════════════════════════════════════════════════════
// invite
// ══════════════════════════════════════════════════════════════════════════

const BASE_INVITE = {
  firstName: "Jane",
  lastName: "Doe",
  email: "jane@example.com",
  role: "member",
  status: "active",
} as const;

describe("profilesRouter.invite — plan-limit gate", () => {
  it("gates only the members cap for an active member invite", async () => {
    await makeCaller().invite({ ...BASE_INVITE, role: "member", status: "active" });

    expect(mockRunWithCapGate).toHaveBeenCalledTimes(1);
    expect(mockRunWithCapGate).toHaveBeenCalledWith(ORG_ID, ["members"], expect.any(Function));
  });

  it("gates both caps for an active admin invite", async () => {
    await makeCaller().invite({ ...BASE_INVITE, role: "admin", status: "active" });

    expect(mockRunWithCapGate).toHaveBeenCalledTimes(1);
    expect(mockRunWithCapGate).toHaveBeenCalledWith(ORG_ID, ["members", "admins"], expect.any(Function));
  });

  it("gates no caps for a pending member invite (non-counted status)", async () => {
    await makeCaller().invite({ ...BASE_INVITE, role: "member", status: "pending" });

    expect(mockRunWithCapGate).toHaveBeenCalledTimes(1);
    expect(mockRunWithCapGate).toHaveBeenCalledWith(ORG_ID, [], expect.any(Function));
  });

  it("gates no caps for a pending admin invite (status doesn't count)", async () => {
    await makeCaller().invite({ ...BASE_INVITE, role: "admin", status: "pending" });

    expect(mockRunWithCapGate).toHaveBeenCalledTimes(1);
    expect(mockRunWithCapGate).toHaveBeenCalledWith(ORG_ID, [], expect.any(Function));
  });

  it("translates members cap overflow to TRPCError FORBIDDEN without inserting a profile row", async () => {
    // Gate rejects before the action runs — no orphan profile must be created.
    mockRunWithCapGate.mockRejectedValueOnce(planLimitError("members"));

    await expect(makeCaller().invite({ ...BASE_INVITE, role: "member", status: "active" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockInsertOnConflict).not.toHaveBeenCalled();
  });

  it("rejects with ConflictError (re-thrown through gate) when email already exists in org", async () => {
    // Existing profile found inside the gate action — gate passes but action throws ConflictError.
    mockSelectLimit.mockResolvedValueOnce([{ id: "existing-profile" }]);

    await expect(makeCaller().invite({ ...BASE_INVITE, role: "member", status: "active" })).rejects.toMatchObject({
      message: expect.stringContaining("already exists"),
    });
  });

  it("creates the profile row without writing the legacy auth user column", async () => {
    await makeCaller().invite({ ...BASE_INVITE, role: "member", status: "pending" });

    expect(mockInsertValues).toHaveBeenCalledTimes(1);
    expect(mockInsertValues.mock.calls[0]?.[0]).not.toHaveProperty("clerkUserId");
  });

  it("logs gate-internal failures when runWithCapGate rejects a non-domain error", async () => {
    mockRunWithCapGate.mockRejectedValueOnce(new Error("database unavailable"));

    await expect(makeCaller().invite({ ...BASE_INVITE, role: "member", status: "active" })).rejects.toThrow(
      "database unavailable",
    );
    expect(consoleErrorSpy).toHaveBeenCalled();
  });
});

describe("profilesRouter.updateStatus — validation", () => {
  it("rejects unknown profile status", async () => {
    await expect(makeCaller().updateStatus({ profileId: PROFILE_ID, status: "not_a_status" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("rejects invalid transition on the fast path (non-counted target status)", async () => {
    mockSelectLimit.mockResolvedValueOnce([{ status: "active" }]);

    await expect(makeCaller().updateStatus({ profileId: PROFILE_ID, status: "pending" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});

describe("profilesRouter.updatePartial", () => {
  it("does not hit the database when no fields are provided", async () => {
    await makeCaller().updatePartial({ profileId: PROFILE_ID, data: {} });

    expect(mockDb.update).not.toHaveBeenCalled();
  });
});
