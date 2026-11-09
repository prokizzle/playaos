import { ConflictError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  /** Referee ids returned by each referee read, in order. */
  refereeReads: [] as string[][],
  /** Ids that exist in the org. */
  existing: new Set<string>(),
  calls: [] as { kind: "referees" | "lock"; ids?: string[]; mode?: string }[],
}));
vi.mock("@playa-os/db/schema", () => ({ profiles: { id: "id", orgId: "org_id", referredByUserId: "referred_by" } }));
vi.mock("drizzle-orm", () => ({
  and: (...parts: unknown[]) => parts,
  asc: (column: unknown) => column,
  eq: (column: unknown, value: unknown) => ({ column, value }),
  inArray: (column: unknown, values: unknown[]) => ({ column, values }),
}));

import { ProfileIdSet } from "../shared/profile-id-set";
import { lockProfilesForDelete, PROFILE_DELETE_CONFLICT } from "./profile-delete-lock";

type Part = { column?: unknown; values?: string[] };

const tx = {
  select: () => ({
    from: () => ({
      where: (parts: Part[]) => {
        const list = parts.find((part) => Array.isArray(part.values));
        if (list?.column === "referred_by") {
          m.calls.push({ kind: "referees" });
          const ids = m.refereeReads.shift() ?? [];
          return Promise.resolve(ids.map((id) => ({ id })));
        }
        const ids = list?.values ?? [];
        return {
          orderBy: () => ({
            for: async (mode: string) => {
              m.calls.push({ kind: "lock", ids: [...ids], mode });
              return ids.filter((id) => m.existing.has(id)).map((id) => ({ id }));
            },
          }),
        };
      },
    }),
  }),
} as unknown as Parameters<typeof lockProfilesForDelete>[0];

const A = "aaaaaaaa-0000-4000-8000-000000000000";
const B = "bbbbbbbb-0000-4000-8000-000000000000";
const C = "cccccccc-0000-4000-8000-000000000000";
const D = "dddddddd-0000-4000-8000-000000000000";

beforeEach(() => {
  m.refereeReads = [];
  m.existing = new Set([A, B, C, D]);
  m.calls = [];
});

describe("lockProfilesForDelete (playa-0i3qp.11.2.33 PR3a review)", () => {
  it("locks the target FOR UPDATE and its referees FOR NO KEY UPDATE, in id order, one statement per run", async () => {
    // Target C referred A and D: A < C < D.
    m.refereeReads = [
      [A, D],
      [A, D],
    ];

    expect(await lockProfilesForDelete(tx, "org", [C])).toEqual(new ProfileIdSet([C]));

    expect(m.calls).toEqual([
      { kind: "referees" },
      { kind: "lock", ids: [A], mode: "no key update" },
      { kind: "lock", ids: [C], mode: "update" },
      { kind: "lock", ids: [D], mode: "no key update" },
      { kind: "referees" },
    ]);
  });

  it("puts alsoLock ids in the same pass, NO KEY UPDATE by default and FOR UPDATE on request", async () => {
    m.refereeReads = [[], []];
    await lockProfilesForDelete(tx, "org", [B], { alsoLock: [A, D] });
    expect(m.calls.filter((call) => call.kind === "lock")).toEqual([
      { kind: "lock", ids: [A], mode: "no key update" },
      { kind: "lock", ids: [B], mode: "update" },
      { kind: "lock", ids: [D], mode: "no key update" },
    ]);

    m.calls = [];
    m.refereeReads = [[], []];
    await lockProfilesForDelete(tx, "org", [B], { alsoLock: [A], alsoLockMode: "update" });
    expect(m.calls.filter((call) => call.kind === "lock")).toEqual([{ kind: "lock", ids: [A, B], mode: "update" }]);
  });

  it("lowercases ids so the sort matches Postgres uuid order, and skips a target that is also referee", async () => {
    // Target A referred target B (both deleted together): B is a target, not a referee.
    m.refereeReads = [[B], [B]];
    const locked = await lockProfilesForDelete(tx, "org", [B.toUpperCase(), A]);
    expect(locked).toEqual(new ProfileIdSet([A, B]));
    expect(m.calls.filter((call) => call.kind === "lock")).toEqual([{ kind: "lock", ids: [A, B], mode: "update" }]);
  });

  it("returns only targets that exist in the org", async () => {
    m.existing = new Set([A]);
    m.refereeReads = [[], []];
    expect(await lockProfilesForDelete(tx, "org", [B])).toEqual(new ProfileIdSet());
  });

  it("throws ConflictError when a referee appeared between the read and the locks", async () => {
    m.refereeReads = [[A], [A, D]];
    const error = await lockProfilesForDelete(tx, "org", [C]).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ message: PROFILE_DELETE_CONFLICT });
  });

  it("accepts a referee set that shrank under the locks", async () => {
    m.refereeReads = [[A, D], [A]];
    await expect(lockProfilesForDelete(tx, "org", [C])).resolves.toEqual(new ProfileIdSet([C]));
  });

  it("does nothing for an empty target list", async () => {
    expect(await lockProfilesForDelete(tx, "org", [])).toEqual(new ProfileIdSet());
    expect(m.calls).toEqual([]);
  });

  it("finds a target sent as an uppercase uuid in the ids it returns (playa-0i3qp.11.2.55)", async () => {
    m.refereeReads = [[], []];
    const locked = await lockProfilesForDelete(tx, "org", [C.toUpperCase()]);
    expect(locked.has(C.toUpperCase())).toBe(true);
    expect(locked.has(C)).toBe(true);
  });
});
