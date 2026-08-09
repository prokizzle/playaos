import { beforeEach, describe, expect, it, vi } from "vitest";

const { assignmentRows, accountRows, capturedWhere } = vi.hoisted(() => ({
  assignmentRows: { value: [] as Array<{ shelterType: string }> },
  accountRows: { value: [] as Array<{ preferredShelter: string | null }> },
  capturedWhere: { value: undefined as unknown },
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

import { resolveShelterType } from "./shelter-preference";

describe("resolveShelterType", () => {
  beforeEach(() => {
    assignmentRows.value = [];
    accountRows.value = [];
  });

  it("prefers an explicit argument over everything else", async () => {
    assignmentRows.value = [{ shelterType: "rv" }];
    expect(await resolveShelterType({ explicit: "tent", supabaseUserId: "u1", year: 2026 })).toBe("tent");
  });

  it("infers from a single shelter assignment", async () => {
    assignmentRows.value = [{ shelterType: "shiftpod" }];
    expect(await resolveShelterType({ supabaseUserId: "u1", year: 2026 })).toBe("shiftpod");
  });

  it("declines to guess when the user has assignments in two camps", async () => {
    // A wrong inferred shelter silently hides gear the caller needs, and they
    // cannot tell filtering happened. No filter is the safer failure.
    assignmentRows.value = [{ shelterType: "shiftpod" }, { shelterType: "rv" }];
    accountRows.value = [{ preferredShelter: null }];
    expect(await resolveShelterType({ supabaseUserId: "u1", year: 2026 })).toBeNull();
  });

  it("falls back to the account preference when there is no assignment", async () => {
    accountRows.value = [{ preferredShelter: "hexayurt" }];
    expect(await resolveShelterType({ supabaseUserId: "u1", year: 2026 })).toBe("hexayurt");
  });

  it("returns null for an anonymous caller", async () => {
    expect(await resolveShelterType({ year: 2026 })).toBeNull();
  });

  it("rejects an explicit value outside the allowed set", async () => {
    expect(await resolveShelterType({ explicit: "yurt-ish", year: 2026 })).toBeNull();
  });

  it("scopes the assignment lookup to the given org", async () => {
    assignmentRows.value = [{ shelterType: "hexayurt" }];
    await resolveShelterType({ supabaseUserId: "u1", orgId: "org-1", year: 2026 });
    const withOrg = capturedWhere.value;

    await resolveShelterType({ supabaseUserId: "u1", year: 2026 });
    const withoutOrg = capturedWhere.value;

    expect(withOrg).not.toEqual(withoutOrg);
  });
});
