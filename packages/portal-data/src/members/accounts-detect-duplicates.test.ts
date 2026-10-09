import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rows: [] as unknown[][] }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        where: () => {
          const rows = m.rows.shift() ?? [];
          const promise = Promise.resolve(rows) as Promise<unknown[]> & { groupBy: () => Promise<unknown[]> };
          promise.groupBy = async () => rows;
          return promise;
        },
      }),
    }),
    execute: async () => [],
  },
}));
vi.mock("@playa-os/db/schema", () => ({ profiles: {}, applications: {}, dismissedDuplicates: {} }));
vi.mock("drizzle-orm", () => ({ and: vi.fn(), eq: vi.fn(), sql: vi.fn() }));

import { detectDuplicates } from "./accounts-detect-duplicates";

it("keeps a dismissed pair hidden when both profiles still match a third profile", async () => {
  const profiles = ["a", "b", "c"].map((id) => ({
    id,
    firstName: "Sam",
    lastName: "Camp",
    normalizedName: "sam camp",
  }));
  m.rows.push(profiles, [], [{ a: "a", b: "b" }]);
  const groups = await detectDuplicates("org");
  expect(groups.map((group) => group.profiles.map((profile) => profile.id))).toEqual([
    ["a", "c"],
    ["b", "c"],
  ]);
});
