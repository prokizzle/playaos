import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

// The save re-authorizes the token the page bound (ADR-129) through the real
// resolveRenderedEventScope; only its data lookups are mocked.
const {
  mockResolveEventContextSelection,
  mockReadRequestEventSelection,
  mockActiveYear,
  mockYearScope,
  mockComparisonYear,
} = vi.hoisted(() => ({
  mockResolveEventContextSelection: vi.fn(),
  mockReadRequestEventSelection: vi.fn(),
  mockActiveYear: vi.fn(),
  mockYearScope: vi.fn(),
  mockComparisonYear: vi.fn(),
}));
vi.mock("@playa-os/portal-auth", () => ({ resolveEventContextSelection: mockResolveEventContextSelection }));
// The request's event selection (another tab's choice) must never decide a save's scope.
vi.mock("@/lib/request-event-context", () => ({
  MEMBER_EVENT_OPTIONS: { allowEvent: () => true },
  readRequestEventSelection: mockReadRequestEventSelection,
}));
// The annual token's year must still be the configured camp year, with no event (ADR-132).
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: mockActiveYear }));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: mockYearScope,
}));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventComparisonYear: mockComparisonYear,
}));

// Drizzle mock helpers. The action chains:
//   db.select({...}).from(commitments).where(...) — one lookup of every active
//                                                   definition in scope.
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
    name: { name: "name" },
    eventId: { name: "eventId" },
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
  isNotNull: (col: unknown) => ({ __isNotNull: col }),
  or: (...conds: unknown[]) => ({ __or: conds }),
}));

import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import * as commitmentActions from "./actions";
import { saveMemberCommitments } from "./actions";
import { SAVE_COMMITMENTS_FAILED, STALE_COMMITMENTS_SCOPE } from "./save-commitments-messages";

/** The pay-dues and commitments pages bind `eventScopeToken(scope)`: the rendered camp year. */
const ANNUAL = "annual:2026";

function integerDef(
  id: string,
  opts: { minValue?: number | null; maxValue?: number | null; name?: string; eventId?: string | null } = {},
) {
  return {
    id,
    name: opts.name ?? id,
    eventId: opts.eventId ?? null,
    dataType: "integer",
    minValue: opts.minValue ?? null,
    maxValue: opts.maxValue ?? null,
  };
}

function booleanDef(id: string) {
  return { id, name: id, eventId: null, dataType: "boolean", minValue: null, maxValue: null };
}

describe("saveMemberCommitments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveEventContextSelection.mockReset();
    mockReadRequestEventSelection.mockReset();
    mockActiveYear.mockReset();
    mockActiveYear.mockResolvedValue({ year: 2026 });
    mockYearScope.mockReset();
    mockYearScope.mockResolvedValue({ status: "annual", year: 2026 });
    mockComparisonYear.mockReset();
    mockComparisonYear.mockResolvedValue(2027);
    setDefRows([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("upserts every commitment value inside a transaction and invalidates cache", async () => {
    // The configured camp year (2026) decides the row, whatever the clock says.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
    setDefRows([integerDef("commitment-int", { minValue: 0, maxValue: 10 }), booleanDef("commitment-bool")]);

    const result = await saveMemberCommitments(ANNUAL, {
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
        year: 2026,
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
    const result = await saveMemberCommitments(ANNUAL, {});

    expect(result).toEqual({ success: true });
    expect(mockSelectWhere).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects unknown commitmentId and writes nothing", async () => {
    setDefRows([]);

    const result = await saveMemberCommitments(ANNUAL, { "ghost-commitment": 3 });

    expect(result).toEqual({ success: false, error: "Unknown commitment: ghost-commitment" });
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(invalidate.memberCommitments).not.toHaveBeenCalled();
  });

  it("rejects type-mismatched value and writes nothing", async () => {
    setDefRows([integerDef("commitment-int")]);

    const result = await saveMemberCommitments(ANNUAL, { "commitment-int": true });

    expect(result.success).toBe(false);
    expect(result.error).toContain("must be an integer");
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects out-of-bounds integer (below min) and writes nothing", async () => {
    setDefRows([integerDef("commitment-int", { minValue: 1, maxValue: 5 })]);

    const result = await saveMemberCommitments(ANNUAL, { "commitment-int": 0 });

    expect(result.success).toBe(false);
    expect(result.error).toContain(">= 1");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects out-of-bounds integer (above max) and writes nothing", async () => {
    setDefRows([integerDef("commitment-int", { minValue: 1, maxValue: 5 })]);

    const result = await saveMemberCommitments(ANNUAL, { "commitment-int": 99 });

    expect(result.success).toBe(false);
    expect(result.error).toContain("<= 5");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects boolean type mismatch and writes nothing", async () => {
    setDefRows([booleanDef("commitment-bool")]);

    const result = await saveMemberCommitments(ANNUAL, { "commitment-bool": 1 as unknown as boolean });

    expect(result.success).toBe(false);
    expect(result.error).toContain("must be a boolean");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("validates against one SELECT of the in-scope definitions, scoped to orgId + year", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
    setDefRows([integerDef("commitment-int", { minValue: 0, maxValue: 10 }), booleanDef("commitment-bool")]);

    await saveMemberCommitments(ANNUAL, { "commitment-int": 5, "commitment-bool": true });

    // One SELECT for all definitions, not one per submitted id.
    expect(mockSelectWhere).toHaveBeenCalledTimes(1);

    type Cond = { __eq?: [unknown, unknown]; __isNull?: unknown; __and?: Cond[] };
    const lookupWhere = mockSelectWhere.mock.calls[0]?.[0] as { __and: Cond[] };
    const eqValues = lookupWhere.__and.filter((c) => c.__eq).map((c) => c.__eq?.[1]);
    // Annual path: year filter (F4) is paired with event_id IS NULL so event-owned rows are excluded.
    const annualScope = lookupWhere.__and.find((c) => c.__and)?.__and ?? [];

    expect(eqValues).toContain("org-1");
    expect(eqValues).toContain(true); // isActive
    expect(annualScope.map((c) => c.__eq?.[1])).toContain(2026);
    expect(annualScope.some((c) => "__isNull" in c)).toBe(true);

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1", memberId: "member-1" }));
  });

  it("scopes the lookup and the saved rows to the selected event instead of the year", async () => {
    mockResolveEventContextSelection.mockResolvedValueOnce({
      id: "event-1",
      status: "published",
      startDate: "2027-08-25",
    });
    setDefRows([integerDef("commitment-int", { minValue: 0, maxValue: 10 })]);

    await saveMemberCommitments("event-1", { "commitment-int": 5 });

    expect(mockComparisonYear).toHaveBeenCalledWith("org-1", "event-1", "2027-08-25");
    expect(mockActiveYear).not.toHaveBeenCalled();

    type Cond = { __eq?: [unknown, unknown]; __isNull?: unknown; __and?: Cond[]; __or?: Cond[] };
    const lookupWhere = mockSelectWhere.mock.calls[0]?.[0] as { __and: Cond[] };
    // Event path: the event's own definitions OR reusable (event_id IS NULL AND year IS NULL) ones.
    const eventScope = lookupWhere.__and.find((c) => c.__or)?.__or ?? [];
    expect(eventScope[0]?.__eq?.[1]).toBe("event-1");
    expect(eventScope[1]?.__and?.filter((c) => "__isNull" in c)).toHaveLength(2);
    const topLevelEq = lookupWhere.__and.filter((c) => c.__eq).map((c) => c.__eq?.[1]);
    expect(topLevelEq).not.toContain(2027);
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-1", year: null }));
    // member_commitments_event_key is partial (WHERE event_id IS NOT NULL); ON CONFLICT must name it.
    expect(mockOnConflictDoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ targetWhere: { __isNotNull: { name: "eventId" } } }),
    );
  });

  it("writes to the scope the form was rendered for, even when the preference cookie now says another event", async () => {
    // Another tab switched the preference to event B after this form rendered for event A.
    mockReadRequestEventSelection.mockResolvedValue({
      status: "selected",
      event: { id: "event-B", status: "published" },
    });
    mockResolveEventContextSelection.mockImplementation(async (_actor, selection: { eventId: string }) => ({
      id: selection.eventId,
      status: "published",
    }));
    setDefRows([integerDef("commitment-int", { minValue: 0, maxValue: 10 })]);

    const result = await saveMemberCommitments("event-A", { "commitment-int": 5 });

    expect(result).toEqual({ success: true });
    expect(mockResolveEventContextSelection).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", profileId: "member-1" }),
      { eventId: "event-A", source: "url" },
      "read_member_event",
    );
    expect(mockReadRequestEventSelection).not.toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-A", year: null }));
    expect(mockInsertValues).not.toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-B" }));
  });

  it("rejects a submitted event scope the member can no longer access, writing nothing", async () => {
    mockResolveEventContextSelection.mockResolvedValueOnce(undefined);
    setDefRows([integerDef("commitment-int")]);

    const result = await saveMemberCommitments("event-A", { "commitment-int": 5 });

    expect(result).toEqual({ success: false, error: STALE_COMMITMENTS_SCOPE });
    // An expected, user-driven rejection is not logged as an operational error.
    expect(logError).not.toHaveBeenCalled();
    expect(mockSelectWhere).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects a reusable definition shadowed by an event-owned one with the same name", async () => {
    mockResolveEventContextSelection.mockResolvedValue({ id: "event-1", status: "published" });
    setDefRows([
      integerDef("reusable-shifts", { name: "shifts", eventId: null }),
      integerDef("event-shifts", { name: "shifts", eventId: "event-1" }),
    ]);

    const shadowed = await saveMemberCommitments("event-1", { "reusable-shifts": 2 });
    expect(shadowed).toEqual({ success: false, error: "Unknown commitment: reusable-shifts" });
    expect(mockInsertValues).not.toHaveBeenCalled();

    const effective = await saveMemberCommitments("event-1", { "event-shifts": 2 });
    expect(effective).toEqual({ success: true });
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ commitmentId: "event-shifts" }));
  });

  it("logs and returns generic error when the database throws", async () => {
    setDefRows([integerDef("commitment-int", { minValue: 0, maxValue: 10 })]);
    mockOnConflictDoUpdate.mockImplementationOnce(() => {
      throw new Error("connection refused");
    });

    const result = await saveMemberCommitments(ANNUAL, { "commitment-int": 5 });

    expect(result).toEqual({ success: false, error: SAVE_COMMITMENTS_FAILED });
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "saveMemberCommitments" });
  });

  it("keeps an annual form valid after another tab picks an event", async () => {
    mockReadRequestEventSelection.mockResolvedValue({
      status: "selected",
      event: { id: "event-B", status: "published" },
    });
    setDefRows([integerDef("commitment-int")]);

    const result = await saveMemberCommitments(ANNUAL, { "commitment-int": 5 });

    expect(result).toEqual({ success: true });
    expect(mockReadRequestEventSelection).not.toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ year: 2026, eventId: undefined }));
  });

  it.each([
    ["the camp year changed after render", () => mockActiveYear.mockResolvedValue({ year: 2027 })],
    ["the camp year was unset", () => mockActiveYear.mockResolvedValue(null)],
    ["the year now has an event", () => mockYearScope.mockResolvedValue({ status: "event", event: { id: "event-1" } })],
  ])("refuses an annual save when %s, writing nothing", async (_label, arrange) => {
    arrange();
    setDefRows([integerDef("commitment-int")]);

    const result = await saveMemberCommitments(ANNUAL, { "commitment-int": 5 });

    expect(result).toEqual({ success: false, error: STALE_COMMITMENTS_SCOPE });
    expect(mockSelectWhere).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("refuses the legacy bare annual token, writing nothing", async () => {
    setDefRows([integerDef("commitment-int")]);

    const result = await saveMemberCommitments("annual", { "commitment-int": 5 });

    expect(result).toEqual({ success: false, error: STALE_COMMITMENTS_SCOPE });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("refuses an event with no year to compare, writing nothing", async () => {
    mockResolveEventContextSelection.mockResolvedValueOnce({ id: "event-1", status: "published", startDate: null });
    mockComparisonYear.mockResolvedValue(null);
    setDefRows([integerDef("commitment-int")]);

    const result = await saveMemberCommitments("event-1", { "commitment-int": 5 });

    expect(result).toEqual({ success: false, error: STALE_COMMITMENTS_SCOPE });
    expect(mockSelectWhere).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("logs a scope lookup failure and returns the generic error, writing nothing", async () => {
    const failure = new Error("db down");
    mockActiveYear.mockRejectedValue(failure);

    const result = await saveMemberCommitments(ANNUAL, { "commitment-int": 5 });

    expect(result).toEqual({ success: false, error: SAVE_COMMITMENTS_FAILED });
    expect(logError).toHaveBeenCalledWith(failure, { action: "saveMemberCommitments" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});

describe('commitments "use server" module surface', () => {
  it("exports only the authenticated save action, not the org/member-keyed loader", () => {
    // Every export of a "use server" file is a callable Server Action, so a loader taking
    // caller-supplied org and member ids must live in the server-only ./queries module.
    expect(Object.keys(commitmentActions).sort()).toEqual(["saveMemberCommitments"]);
    expect("getMemberCommitmentValues" in commitmentActions).toBe(false);
  });
});
