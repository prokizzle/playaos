import { beforeEach, describe, expect, it, vi } from "vitest";

const { assignmentRows, accountRows, capturedWhere, assignmentQueries } = vi.hoisted(() => ({
  assignmentRows: { value: [] as Array<{ shelterType: string }> },
  accountRows: { value: [] as Array<{ preferredShelter: string | null }> },
  capturedWhere: { value: undefined as unknown },
  assignmentQueries: { count: 0 },
}));

// The assignment query joins shelterAssignments -> profiles -> shelters (two
// innerJoins, org-scoped on both), so the mock chain is one level deeper than
// a single-join shape: select().from().innerJoin().innerJoin().where(). The
// account fallback query is unchanged: select().from().where().limit(). The
// assignment query's `.where(...)` call captures its argument so a test can
// prove the org filter genuinely changes the query, without asserting on
// Drizzle's internal AST shape.
vi.mock("../client", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        innerJoin: vi.fn(() => ({
          innerJoin: vi.fn(() => ({
            where: vi.fn(async (condition: unknown) => {
              assignmentQueries.count += 1;
              capturedWhere.value = condition;
              return assignmentRows.value;
            }),
          })),
        })),
        where: vi.fn(() => ({ limit: vi.fn(async () => accountRows.value) })),
      })),
    })),
  },
}));

import { and, eq, isNull } from "drizzle-orm";

import { profiles } from "../schema/profiles";
import { shelterAssignments, shelters } from "../schema/shelters";
import { type PackingShelterScope, resolveShelterType } from "./shelter-preference";

const EVENT: PackingShelterScope = { kind: "event", eventId: "event-1" };
const ANNUAL: PackingShelterScope = { kind: "annual", year: 2026 };
const NONE: PackingShelterScope = { kind: "none" };

describe("resolveShelterType", () => {
  beforeEach(() => {
    assignmentRows.value = [];
    accountRows.value = [];
    capturedWhere.value = undefined;
    assignmentQueries.count = 0;
  });

  it("prefers an explicit argument over everything else", async () => {
    assignmentRows.value = [{ shelterType: "rv" }];
    expect(await resolveShelterType({ explicit: "tent", supabaseUserId: "u1", scope: ANNUAL })).toBe("tent");
  });

  it("infers from a single shelter assignment", async () => {
    assignmentRows.value = [{ shelterType: "shiftpod" }];
    expect(await resolveShelterType({ supabaseUserId: "u1", scope: ANNUAL })).toBe("shiftpod");
  });

  it("declines to guess when the user has assignments in two camps", async () => {
    // A wrong inferred shelter silently hides gear the caller needs, and they
    // cannot tell filtering happened. No filter is the safer failure.
    assignmentRows.value = [{ shelterType: "shiftpod" }, { shelterType: "rv" }];
    accountRows.value = [{ preferredShelter: null }];
    expect(await resolveShelterType({ supabaseUserId: "u1", scope: ANNUAL })).toBeNull();
  });

  it("falls back to the account preference when there is no assignment", async () => {
    accountRows.value = [{ preferredShelter: "hexayurt" }];
    expect(await resolveShelterType({ supabaseUserId: "u1", scope: ANNUAL })).toBe("hexayurt");
  });

  it("returns null for an anonymous caller", async () => {
    expect(await resolveShelterType({ scope: ANNUAL })).toBeNull();
  });

  it("rejects an explicit value outside the allowed set", async () => {
    expect(await resolveShelterType({ explicit: "yurt-ish", scope: ANNUAL })).toBeNull();
  });

  it("scopes the assignment lookup to the given org", async () => {
    assignmentRows.value = [{ shelterType: "hexayurt" }];
    await resolveShelterType({ supabaseUserId: "u1", orgId: "org-1", scope: ANNUAL });
    const withOrg = capturedWhere.value;

    await resolveShelterType({ supabaseUserId: "u1", scope: ANNUAL });
    const withoutOrg = capturedWhere.value;

    expect(withOrg).not.toEqual(withoutOrg);
  });
});

// playa-0i3qp.11.5.12: the assignment lookup follows the request scope rule. An event-created
// shelter stores event_id and no year, so a year predicate would never find it.
describe("resolveShelterType scope", () => {
  beforeEach(() => {
    assignmentRows.value = [];
    accountRows.value = [];
    capturedWhere.value = undefined;
    assignmentQueries.count = 0;
  });

  it("matches the event's shelters by event_id only, with no year predicate", async () => {
    assignmentRows.value = [{ shelterType: "rv" }];
    expect(await resolveShelterType({ supabaseUserId: "u1", orgId: "org-1", scope: EVENT })).toBe("rv");
    expect(capturedWhere.value).toEqual(
      and(eq(profiles.supabaseUserId, "u1"), eq(shelters.eventId, "event-1"), eq(shelterAssignments.orgId, "org-1")),
    );
  });

  it("matches annual shelters by year with event_id NULL, so an event's shelter never answers", async () => {
    assignmentRows.value = [{ shelterType: "tent" }];
    expect(await resolveShelterType({ supabaseUserId: "u1", orgId: "org-1", scope: ANNUAL })).toBe("tent");
    expect(capturedWhere.value).toEqual(
      and(
        eq(profiles.supabaseUserId, "u1"),
        and(isNull(shelters.eventId), eq(shelters.year, 2026)),
        eq(shelterAssignments.orgId, "org-1"),
      ),
    );
  });

  it("reads no assignment under scope none", async () => {
    assignmentRows.value = [{ shelterType: "rv" }];
    accountRows.value = [{ preferredShelter: null }];
    expect(await resolveShelterType({ supabaseUserId: "u1", orgId: "org-1", scope: NONE })).toBeNull();
    expect(assignmentQueries.count).toBe(0);
  });

  it("keeps the explicit shelter under scope none", async () => {
    expect(await resolveShelterType({ explicit: "shiftpod", supabaseUserId: "u1", scope: NONE })).toBe("shiftpod");
  });

  it("keeps the account preference under scope none", async () => {
    accountRows.value = [{ preferredShelter: "hexayurt" }];
    expect(await resolveShelterType({ supabaseUserId: "u1", scope: NONE })).toBe("hexayurt");
    expect(assignmentQueries.count).toBe(0);
  });
});
