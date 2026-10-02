import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Tier 1 coverage (PLA-211): check-in is the on-playa critical path and runs on
 * `dbAdmin` (RLS bypassed). checkIn/checkOut verify the target row belongs to
 * the caller's org before writing — the FK on checkin_log.user_id targets
 * profiles.id only, so without that predicate an admin in org A could check in a
 * profile from org B. The drizzle conditions are mocked into inspectable objects
 * so each predicate is asserted rather than assumed.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    selectRows: [] as unknown[][],
    leftJoinConditions: [] as unknown[],
    whereConditions: [] as unknown[],
    profileQueryWhere: [] as unknown[],
    checkinQueryWhere: [] as unknown[],
    profileQueryResults: [] as unknown[],
    checkinQueryResults: [] as unknown[],
    insertValues: [] as unknown[],
    updateWhere: [] as unknown[],
    insertReturning: [] as unknown[],
  };

  function selectChain(rows: unknown[]) {
    const chain: Record<string, unknown> = {};
    chain.from = () => chain;
    chain.leftJoin = (_table: unknown, cond: unknown) => {
      state.leftJoinConditions.push(cond);
      return chain;
    };
    chain.where = (cond: unknown) => {
      state.whereConditions.push(cond);
      return chain;
    };
    chain.orderBy = () => chain;
    chain.limit = () => chain;
    // biome-ignore lint/suspicious/noThenProperty: intentional thenable stub
    chain.then = (onfulfilled: unknown, onrejected: unknown) =>
      Promise.resolve(rows).then(onfulfilled as never, onrejected as never);
    return chain;
  }

  return {
    state,
    selectChain,
    mockSelect: vi.fn(() => selectChain(state.selectRows.shift() ?? [])),
    mockRequireAdminContext: vi.fn(),
    mockTrack: vi.fn().mockResolvedValue(undefined),
    mockAdminCheckin: vi.fn(),
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  isNull: (left: unknown): Condition => ({ type: "isNull", left }),
  desc: (left: unknown): Condition => ({ type: "desc", left }),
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
    select: h.mockSelect,
    insert: () => ({
      values: (values: unknown) => {
        h.state.insertValues.push(values);
        return { returning: () => Promise.resolve(h.state.insertReturning.shift() ?? []) };
      },
    }),
    update: () => ({
      set: () => ({
        where: (cond: unknown) => {
          h.state.updateWhere.push(cond);
          return Promise.resolve(undefined);
        },
      }),
    }),
    query: {
      profiles: {
        findFirst: (args: { where: unknown }) => {
          h.state.profileQueryWhere.push(args.where);
          return Promise.resolve(h.state.profileQueryResults.shift() ?? null);
        },
      },
      checkinLog: {
        findFirst: (args: { where: unknown }) => {
          h.state.checkinQueryWhere.push(args.where);
          return Promise.resolve(h.state.checkinQueryResults.shift() ?? null);
        },
      },
    },
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminCheckin: h.mockAdminCheckin } }));
vi.mock("@playa-os/portal-data/analytics", () => ({
  track: h.mockTrack,
  EVENTS: { MEMBER_CHECKED_IN: "member_checked_in", MEMBER_CHECKED_OUT: "member_checked_out" },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { checkIn, checkOut, getActiveMembers, getCheckinHistory, getPresenceList } from "./actions";

function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) boundValues(sub, out);
  else if (c.type === "eq") out.push(c.right);
  return out;
}

function leftColumns(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) leftColumns(sub, out);
  else if (c.type === "eq") out.push(c.left);
  return out;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.state.selectRows.length = 0;
  h.state.leftJoinConditions.length = 0;
  h.state.whereConditions.length = 0;
  h.state.profileQueryWhere.length = 0;
  h.state.checkinQueryWhere.length = 0;
  h.state.profileQueryResults.length = 0;
  h.state.checkinQueryResults.length = 0;
  h.state.insertValues.length = 0;
  h.state.updateWhere.length = 0;
  h.state.insertReturning.length = 0;
  h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  h.state.profileQueryResults.push({ id: "member-1" });
  h.state.checkinQueryResults.push({ userId: "member-1" });
  h.state.insertReturning.push([{ id: "checkin-1", checkedInAt: "2026-09-01T00:00:00.000Z" }]);
});

describe("checkIn", () => {
  it("looks the member up scoped to the org, inserts, invalidates and tracks", async () => {
    const result = await checkIn("member-1", "general", "arrived");

    expect(result.success).toBe(true);
    if (result.success)
      expect(result.data).toEqual({ checkinId: "checkin-1", checkedInAt: "2026-09-01T00:00:00.000Z" });
    expect(boundValues(h.state.profileQueryWhere[0])).toEqual(expect.arrayContaining(["member-1", "org-1"]));
    expect(leftColumns(h.state.profileQueryWhere[0])).toEqual(
      expect.arrayContaining(["profiles.id", "profiles.orgId"]),
    );
    expect(h.state.insertValues[0]).toEqual({ userId: "member-1", type: "general", notes: "arrived", orgId: "org-1" });
    expect(h.mockAdminCheckin).toHaveBeenCalledOnce();
    expect(h.mockTrack).toHaveBeenCalledWith("member-1", "member_checked_in", { type: "general" });
  });

  it("rejects a member from another org with NOT_FOUND and does not insert", async () => {
    h.state.profileQueryResults.length = 0;

    const result = await checkIn("foreign-member", "general", "");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(h.state.insertValues).toHaveLength(0);
  });

  it("rejects an unknown check-in type with VALIDATION", async () => {
    const result = await checkIn("member-1", "bogus", "");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
      expect(result.error).toContain("Invalid check-in type");
    }
    expect(h.state.insertValues).toHaveLength(0);
  });

  it("defaults an empty type to general", async () => {
    await checkIn("member-1", "", "");
    expect(h.state.insertValues[0]).toEqual(expect.objectContaining({ type: "general" }));
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await checkIn("member-1", "general", "");
    expect(result.success).toBe(false);
    expect(h.state.insertValues).toHaveLength(0);
  });
});

describe("checkOut", () => {
  it("looks the row up scoped to the org and scopes the update the same way", async () => {
    const result = await checkOut("checkin-1");

    expect(result.success).toBe(true);
    expect(boundValues(h.state.checkinQueryWhere[0])).toEqual(expect.arrayContaining(["checkin-1", "org-1"]));
    expect(boundValues(h.state.updateWhere[0])).toEqual(expect.arrayContaining(["checkin-1", "org-1"]));
    expect(h.mockAdminCheckin).toHaveBeenCalledOnce();
    expect(h.mockTrack).toHaveBeenCalledWith("member-1", "member_checked_out", { checkinId: "checkin-1" });
  });

  it("rejects a stale or cross-org id with NOT_FOUND and does not update", async () => {
    h.state.checkinQueryResults.length = 0;

    const result = await checkOut("foreign-checkin");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(h.state.updateWhere).toHaveLength(0);
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await checkOut("checkin-1");
    expect(result.success).toBe(false);
    expect(h.state.updateWhere).toHaveLength(0);
  });
});

describe("reads", () => {
  it("getPresenceList maps rows, scopes the join and where to the org", async () => {
    h.state.selectRows.push([
      {
        id: "c-1",
        userId: "member-1",
        type: "general",
        checkedInAt: "2026-09-01T00:00:00.000Z",
        notes: null,
        profileName: "Ada",
        profileEmail: "ada@example.com",
      },
      {
        id: "c-2",
        userId: "gone",
        type: null,
        checkedInAt: "2026-09-01T01:00:00.000Z",
        notes: "x",
        profileName: null,
        profileEmail: null,
      },
    ]);

    const rows = await getPresenceList();

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ checkinId: "c-1", name: "Ada", email: "ada@example.com" });
    expect(rows[1]).toMatchObject({ checkinId: "c-2", name: "Unknown", email: "" });
    // The profile join is org-scoped, and the where filters by it too.
    expect(boundValues(h.state.leftJoinConditions[0])).toContain("org-1");
    expect(boundValues(h.state.whereConditions[0])).toContain("org-1");
  });

  it("getActiveMembers filters active profiles to the org", async () => {
    h.state.selectRows.push([{ id: "member-1", name: "Ada", email: "ada@example.com" }]);

    const rows = await getActiveMembers();

    expect(rows).toEqual([{ id: "member-1", name: "Ada", email: "ada@example.com" }]);
    expect(boundValues(h.state.whereConditions[0])).toEqual(expect.arrayContaining(["active", "org-1"]));
  });

  it("getCheckinHistory maps rows and scopes the join/where to the org", async () => {
    h.state.selectRows.push([
      {
        id: "c-1",
        userId: "member-1",
        type: "general",
        checkedInAt: "2026-09-01T00:00:00.000Z",
        checkedOutAt: null,
        notes: null,
        profileName: "Ada",
        profileEmail: "ada@example.com",
      },
    ]);

    const rows = await getCheckinHistory(10);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "c-1", name: "Ada" });
    expect(boundValues(h.state.leftJoinConditions[0])).toContain("org-1");
    expect(boundValues(h.state.whereConditions[0])).toContain("org-1");
  });

  it("getPresenceList is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    await expect(getPresenceList()).rejects.toThrow(ForbiddenError);
  });
});
