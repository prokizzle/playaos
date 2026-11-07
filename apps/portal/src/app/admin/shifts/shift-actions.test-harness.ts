/**
 * Shared Vitest harness for admin shift action tests.
 *
 * Import this module before the action under test so `vi.mock` factories run
 * first. Plain `vi.fn()` exports (not `vi.hoisted`) so the harness can be shared
 * across files — Vitest forbids exporting hoisted bindings from a helper module.
 */
import { vi } from "vitest";

export const mocks = {
  mockInsertValues: vi.fn().mockResolvedValue([] as unknown[]),
  mockDeleteWhere: vi.fn().mockResolvedValue([] as unknown[]),
  mockUpdateSet: vi.fn(),
  mockUpdateWhere: vi.fn().mockResolvedValue([] as unknown[]),
  mockSelectWhere: vi.fn().mockResolvedValue([] as unknown[]),
  mockInnerJoin: vi.fn(),
  mockFindFirst: vi.fn(),
  mockDeleteFn: vi.fn(),
  mockGetActiveYear: vi.fn().mockResolvedValue({ year: 2025, orgId: "org-1", status: "active" }),
  selectChainState: { pendingResult: Promise.resolve([] as unknown[]) },
  /** Captured from the cache mock — prefer this over importing `invalidate`. */
  invalidateAdminShifts: vi.fn(),
  track: vi.fn(),
  updateShiftRecord: vi.fn().mockResolvedValue({ id: "shift-123" }),
  deleteShiftRecord: vi.fn().mockResolvedValue(true),
  removeSignup: vi.fn().mockResolvedValue(true),
  lockShifts: vi.fn(),
  lockForSignup: vi.fn(),
  overAssign: vi.fn(),
  targetProfile: vi.fn(),
  sendPush: vi.fn().mockResolvedValue(undefined),
};

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

vi.mock("@playa-os/db/client", () => {
  function makeSelectChain() {
    let pendingResult: Promise<unknown> = Promise.resolve([]);
    const chain: Record<string, unknown> = {};
    chain.from = vi.fn(() => chain);
    chain.innerJoin = (...args: unknown[]) => {
      mocks.mockInnerJoin(...args);
      return chain;
    };
    chain.leftJoin = vi.fn(() => chain);
    chain.orderBy = vi.fn(() => chain);
    chain.limit = vi.fn(() => chain);
    chain.where = (...args: unknown[]) => {
      pendingResult = mocks.mockSelectWhere(...args);
      return chain;
    };
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for Drizzle query chain
    chain.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      pendingResult.then(resolve, reject);
    return chain;
  }

  const insertChain: Record<string, unknown> = {};
  let lastInsertedRows: Array<{ userId: string }> = [];
  insertChain.values = (...args: unknown[]) => {
    mocks.mockInsertValues(...args);
    lastInsertedRows = (Array.isArray(args[0]) ? args[0] : [args[0]]) as Array<{ userId: string }>;
    return insertChain;
  };
  insertChain.onConflictDoNothing = vi.fn(() => insertChain);
  insertChain.returning = vi.fn(() => Promise.resolve(lastInsertedRows.map((r) => ({ userId: r.userId }))));
  // biome-ignore lint/suspicious/noThenProperty: mock thenable for Drizzle insert chain
  insertChain.then = (resolve: (v: unknown[]) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve([]).then(resolve, reject);

  const database = {
    select: vi.fn(() => makeSelectChain()),
    insert: vi.fn(() => insertChain),
    delete: (...args: unknown[]) => {
      mocks.mockDeleteFn(...args);
      return { where: mocks.mockDeleteWhere };
    },
    update: () => ({
      set: (...setArgs: unknown[]) => {
        mocks.mockUpdateSet(...setArgs);
        return { where: mocks.mockUpdateWhere };
      },
    }),
    query: {
      profiles: { findFirst: (...args: unknown[]) => mocks.targetProfile(...args) },
      shifts: { findFirst: (...args: unknown[]) => mocks.mockFindFirst(...args) },
      shiftTypes: { findFirst: (...args: unknown[]) => mocks.mockFindFirst(...args) },
      shiftSignups: { findFirst: (...args: unknown[]) => mocks.mockFindFirst(...args) },
      memberCampYears: { findFirst: (...args: unknown[]) => mocks.mockFindFirst(...args) },
      shelterAssignments: { findFirst: (...args: unknown[]) => mocks.mockFindFirst(...args) },
    },
  };
  return { dbAdmin: { ...database, transaction: async (callback: (tx: unknown) => unknown) => callback(database) } };
});

vi.mock("@playa-os/db", async (original) => ({
  ...(await original<typeof import("@playa-os/db")>()),
  updateShift: (...args: unknown[]) => mocks.updateShiftRecord(...args),
  deleteShift: (...args: unknown[]) => mocks.deleteShiftRecord(...args),
  removeShiftSignupAsAdmin: (...args: unknown[]) => mocks.removeSignup(...args),
  lockShiftRows: (...args: unknown[]) => mocks.lockShifts(...args),
  lockShiftForSignup: (...args: unknown[]) => mocks.lockForSignup(...args),
}));

vi.mock("@playa-os/portal-data/shifts/over-assign", () => ({
  logShiftOverAssign: (...args: unknown[]) => mocks.overAssign(...args),
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: (...args: unknown[]) => mocks.mockGetActiveYear(...args),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    supabaseUserId: "sb-admin",
    role: "admin",
    email: "admin@test.com",
  }),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminShifts: mocks.invalidateAdminShifts },
}));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { SHIFT_ASSIGNMENT_CREATED: "Shift Assignment Created" },
  track: mocks.track,
}));

vi.mock("@playa-os/portal-data/notifications/push", () => ({
  sendPush: mocks.sendPush,
  pushNoop: vi.fn(),
}));

/** Reset mock defaults and clear leftover mockResolvedValueOnce queues. */
export function resetMockDefaults(): void {
  mocks.selectChainState.pendingResult = Promise.resolve([]);
  mocks.mockInsertValues.mockReset().mockResolvedValue([]);
  mocks.mockDeleteWhere.mockReset().mockResolvedValue([]);
  mocks.mockUpdateWhere.mockReset().mockResolvedValue([]);
  mocks.mockSelectWhere.mockReset().mockResolvedValue([]);
  mocks.mockInnerJoin.mockReset();
  mocks.mockFindFirst.mockReset();
  mocks.mockDeleteFn.mockReset();
  mocks.mockUpdateSet.mockReset();
  mocks.mockGetActiveYear.mockReset().mockResolvedValue({ year: 2025, orgId: "org-1", status: "active" });
  mocks.invalidateAdminShifts.mockReset();
  mocks.track.mockReset();
  mocks.sendPush.mockReset().mockResolvedValue(undefined);
  mocks.updateShiftRecord.mockReset().mockResolvedValue({ id: "shift-123" });
  mocks.deleteShiftRecord.mockReset().mockResolvedValue(true);
  mocks.removeSignup.mockReset().mockResolvedValue(true);
  mocks.targetProfile.mockReset().mockResolvedValue({ id: "user-1" });
  mocks.lockShifts
    .mockReset()
    .mockImplementation((_tx: unknown, _orgId: unknown, ids: string[]) => ids.map((id) => ({ id })));
  mocks.lockForSignup.mockReset().mockImplementation(async (_tx: unknown, _orgId: unknown, shiftId: string) => ({
    shift: { id: shiftId, event_id: null, max_slots: null },
    participations: new Map(),
    eventTimeZone: null,
  }));
  mocks.overAssign.mockReset().mockResolvedValue(undefined);
}
