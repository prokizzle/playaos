import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  /** Ids that exist in the org, as Postgres prints them (lowercase). */
  existing: new Set<string>(),
  /** The id list each lock query received. */
  queried: [] as string[][],
  /** The lock mode each query asked for, in order. */
  modes: [] as string[],
}));
vi.mock("@playa-os/db/schema", () => ({
  profiles: { id: "id", orgId: "org_id" },
  shelters: {},
  shelterPayerRequests: {},
}));
vi.mock("drizzle-orm", () => ({
  and: (...parts: unknown[]) => parts,
  asc: (column: unknown) => column,
  eq: (column: unknown, value: unknown) => ({ column, value }),
  inArray: (column: unknown, values: unknown[]) => ({ column, values }),
}));

import { lockShelterFeeProfile, lockShelterProfiles } from "./profile-lock";

type Part = { column?: unknown; value?: unknown; values?: string[] };

/** Postgres compares uuids case-insensitively and prints them lowercase; the fake does the same. */
function rowsFor(ids: readonly string[]): { id: string }[] {
  return ids
    .map((id) => id.toLowerCase())
    .filter((id) => m.existing.has(id))
    .map((id) => ({ id }));
}

const tx = {
  select: () => ({
    from: () => ({
      where: (parts: Part[]) => {
        const list = parts.find((part) => Array.isArray(part.values));
        const ids = list?.values ?? [String(parts.find((part) => part.column === "id")?.value)];
        m.queried.push([...ids]);
        const locked = {
          for: async (mode: string) => {
            m.modes.push(mode);
            return rowsFor(ids);
          },
        };
        return { ...locked, orderBy: () => locked };
      },
    }),
  }),
} as unknown as Parameters<typeof lockShelterProfiles>[0];

const A = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const B = "bbbbbbbb-0000-4000-8000-000000000000";

beforeEach(() => {
  m.existing = new Set([A, B]);
  m.queried = [];
  m.modes = [];
});

describe("lockShelterProfiles (playa-0i3qp.11.2.55)", () => {
  it("takes a forUpdate profile FOR UPDATE in the same ascending id pass (#2440 review)", async () => {
    const locked = await lockShelterProfiles(tx, "org-1", [B, A.toUpperCase()], { forUpdate: [A.toUpperCase()] });
    expect(m.queried).toEqual([[A], [B]]);
    expect(m.modes).toEqual(["update", "no key update"]);
    expect([...locked]).toEqual([A, B]);
  });

  it("keeps one NO KEY UPDATE query when no listed profile needs FOR UPDATE", async () => {
    await lockShelterProfiles(tx, "org-1", [A, B], { forUpdate: [] });
    expect(m.queried).toEqual([[A, B]]);
    expect(m.modes).toEqual(["no key update"]);
  });

  it("finds a profile sent as an uppercase uuid among the lowercase ids Postgres returns", async () => {
    const locked = await lockShelterProfiles(tx, "org-1", [A.toUpperCase()]);
    expect(locked.has(A.toUpperCase())).toBe(true);
    expect(locked.has(A)).toBe(true);
  });

  it("queries each profile once, lowercased, whatever case the caller sent", async () => {
    await lockShelterProfiles(tx, "org-1", [A.toUpperCase(), A, B]);
    expect(m.queried).toEqual([[A, B]]);
  });

  it("returns an empty set without querying when there are no ids", async () => {
    const locked = await lockShelterProfiles(tx, "org-1", []);
    expect(locked.size).toBe(0);
    expect(m.queried).toEqual([]);
  });
});

describe("lockShelterFeeProfile (playa-0i3qp.11.2.55)", () => {
  it("locks a profile sent as an uppercase uuid and returns its lowercase id", async () => {
    expect(await lockShelterFeeProfile(tx, "org-1", A.toUpperCase())).toBe(A);
    expect(m.queried).toEqual([[A]]);
  });

  it("returns undefined for a profile that is not in the org", async () => {
    expect(await lockShelterFeeProfile(tx, "org-1", "ffffffff-0000-4000-8000-000000000000")).toBeUndefined();
  });
});
