import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Admin unsure-travel-date roster — members attending this year who have not
 * confirmed arrival or departure. The REST API has coverage; these portal server
 * actions did not.
 *
 * High-risk paths:
 * - getUnsureDateMembers scopes camp-year and profile reads to the admin's org
 *   and the camp's active year (not server clock).
 * - sendDateNudge refuses cross-org member ids (NotFoundError).
 * - sendBulkDateNudges calls requireAdminContext before the empty-array early
 *   return so non-admins cannot probe the action with [].
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  values?: unknown[];
  conditions?: Condition[];
}

const ORG_ID = "org-unsure-1";
const YEAR = 2026;

const h = vi.hoisted(() => {
  const state = {
    campYears: [] as Array<{ userId: string; arrivalDate: string | null; departureDate: string | null }>,
    profiles: [] as Array<{ id: string; email: string | null; firstName: string | null; name: string | null }>,
    profileLookup: null as { id: string } | null,
    queries: [] as { table: string; where: unknown }[],
  };
  return {
    state,
    mockRequireAdminContext: vi.fn(),
    mockGetActiveYear: vi.fn(),
  };
});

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

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  or: (...conditions: Condition[]): Condition => ({ type: "or", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  inArray: (left: unknown, values: unknown[]): Condition => ({ type: "inArray", left, values }),
  isNull: (left: unknown): Condition => ({ type: "isNull", left }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      memberCampYears: {
        findMany: async (args: { where: unknown }) => {
          h.state.queries.push({ table: "memberCampYears", where: args.where });
          return h.state.campYears;
        },
      },
      profiles: {
        findMany: async (args: { where: unknown }) => {
          h.state.queries.push({ table: "profiles", where: args.where });
          return h.state.profiles;
        },
        findFirst: async (args: { where: unknown }) => {
          h.state.queries.push({ table: "profiles.findFirst", where: args.where });
          return h.state.profileLookup;
        },
      },
    },
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: h.mockGetActiveYear }));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
}));

import { getUnsureDateMembers, sendBulkDateNudges, sendDateNudge } from "./actions";

function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  if (!condition || typeof condition !== "object") return out;
  const c = condition as Condition;
  if (c.type === "eq") {
    if (c.right !== undefined) out.push(c.right);
    if (c.left !== undefined) out.push(c.left);
  }
  if (c.type === "inArray" && c.values) out.push(...c.values);
  if (c.conditions) for (const child of c.conditions) boundValues(child, out);
  return out;
}

function conditionIncludes(where: unknown, needle: unknown): boolean {
  return boundValues(where).includes(needle);
}

function hasIsNull(condition: unknown): boolean {
  if (!condition || typeof condition !== "object") return false;
  const c = condition as Condition;
  if (c.type === "isNull") return true;
  return c.conditions?.some(hasIsNull) ?? false;
}

beforeEach(() => {
  h.state.campYears = [];
  h.state.profiles = [];
  h.state.profileLookup = null;
  h.state.queries = [];
  h.mockRequireAdminContext.mockResolvedValue({ orgId: ORG_ID, profileId: "admin-1", role: "admin" });
  h.mockGetActiveYear.mockResolvedValue({ year: YEAR });
});

describe("getUnsureDateMembers", () => {
  it("returns no-active-year when the camp has no active year configured", async () => {
    h.mockGetActiveYear.mockResolvedValueOnce(null);

    const result = await getUnsureDateMembers();

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ kind: "no-active-year" });
    expect(h.state.queries).toHaveLength(0);
  });

  it("scopes the camp-year query to org, active year, attending, and missing dates", async () => {
    h.state.campYears = [{ userId: "member-1", arrivalDate: null, departureDate: "2026-08-28" }];

    await getUnsureDateMembers();

    const campQuery = h.state.queries.find((q) => q.table === "memberCampYears");
    expect(campQuery).toBeDefined();
    expect(conditionIncludes(campQuery?.where, ORG_ID)).toBe(true);
    expect(conditionIncludes(campQuery?.where, YEAR)).toBe(true);
    expect(conditionIncludes(campQuery?.where, "attending")).toBe(true);
    expect(hasIsNull(campQuery?.where)).toBe(true);
  });

  it("returns an empty roster when every attending member has both dates", async () => {
    h.state.campYears = [];

    const result = await getUnsureDateMembers();

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ kind: "ok", members: [] });
    expect(h.state.queries.some((q) => q.table === "profiles")).toBe(false);
  });

  it("joins unsure camp-year rows with org-scoped profile fields", async () => {
    h.state.campYears = [{ userId: "member-1", arrivalDate: null, departureDate: "2026-08-28" }];
    h.state.profiles = [{ id: "member-1", email: "ada@example.com", firstName: "Ada", name: "Ada Member" }];

    const result = await getUnsureDateMembers();

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      kind: "ok",
      members: [
        {
          id: "member-1",
          email: "ada@example.com",
          first_name: "Ada",
          name: "Ada Member",
          arrival_date: null,
          departure_date: "2026-08-28",
        },
      ],
    });

    const profileQuery = h.state.queries.find((q) => q.table === "profiles");
    expect(conditionIncludes(profileQuery?.where, ORG_ID)).toBe(true);
    expect(conditionIncludes(profileQuery?.where, "member-1")).toBe(true);
    expect(conditionIncludes(profileQuery?.where, "member")).toBe(true);
  });
});

describe("sendDateNudge", () => {
  it("rejects a member id outside the admin org", async () => {
    h.state.profileLookup = null;

    const result = await sendDateNudge("member-other-org");

    expect(result.success).toBe(false);
    expect(result.error).toContain("Member not found");
    expect(conditionIncludes(h.state.queries[0]?.where, ORG_ID)).toBe(true);
  });

  it("accepts a member scoped to the admin org (email is a third-party no-op)", async () => {
    h.state.profileLookup = { id: "member-1" };

    const result = await sendDateNudge("member-1");

    expect(result.success).toBe(true);
    expect(conditionIncludes(h.state.queries[0]?.where, ORG_ID)).toBe(true);
    expect(conditionIncludes(h.state.queries[0]?.where, "member-1")).toBe(true);
  });
});

describe("sendBulkDateNudges", () => {
  it("requires admin context before the empty-array early return", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new Error("Forbidden"));

    const result = await sendBulkDateNudges([]);

    expect(result.success).toBe(false);
    expect(h.mockRequireAdminContext).toHaveBeenCalled();
  });

  it("returns zero counts for an empty selection after the admin gate", async () => {
    const result = await sendBulkDateNudges([]);

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ sent: 0, failed: 0 });
    expect(h.mockRequireAdminContext).toHaveBeenCalled();
  });

  it("does not leak another org's member ids through the bulk no-op", async () => {
    const result = await sendBulkDateNudges(["member-1", "member-2"]);

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ sent: 0, failed: 0 });
    expect(h.mockRequireAdminContext).toHaveBeenCalledWith();
    expect(h.state.queries).toHaveLength(0);
  });
});
