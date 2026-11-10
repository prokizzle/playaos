import { applications, dismissedDuplicates, profiles } from "@playa-os/db/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";

const profileRows = vi.hoisted(() => [] as Array<Record<string, unknown>>);
const appRows = vi.hoisted(() => [] as Array<Record<string, unknown>>);
const dismissedRows = vi.hoisted(() => [] as Array<Record<string, unknown>>);
const fuzzyRows = vi.hoisted(() => [] as Array<Record<string, unknown>>);

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-1",
    userId: "admin-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn((table: unknown) => ({
        where: vi.fn(() => {
          if (table === applications) {
            return { groupBy: vi.fn(async () => appRows) };
          }
          if (table === profiles) return Promise.resolve(profileRows);
          if (table === dismissedDuplicates) return Promise.resolve(dismissedRows);
          return Promise.resolve([]);
        }),
      })),
    })),
    execute: vi.fn(async () => fuzzyRows),
  },
}));

import { detectDuplicates } from "./detect-duplicates";

function profile(
  id: string,
  firstName: string,
  lastName: string,
  overrides?: Partial<{ email: string | null; status: string | null }>,
) {
  return {
    id,
    firstName,
    lastName,
    email: overrides?.email ?? `${id}@example.com`,
    status: overrides?.status ?? "active",
    role: "member",
    supabaseUserId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    // Mirrors the production expression exactly:
    // `lower(trim(first_name) || ' ' || trim(last_name))` (detect-duplicates.ts:52).
    // Without the trim, a padded name would group here but not in Postgres.
    normalizedName: `${firstName.trim()} ${lastName.trim()}`.toLowerCase(),
  };
}

describe("detectDuplicates", () => {
  beforeEach(() => {
    profileRows.length = 0;
    appRows.length = 0;
    dismissedRows.length = 0;
    fuzzyRows.length = 0;
  });

  it("surfaces the separate applicant an anonymous embed submit creates for an existing email (playa-0i3qp.11.76)", async () => {
    // An anonymous submit never reuses the matching profile; the person's second profile must still
    // reach the merge tool.
    profileRows.push(profile("existing", "Jane", "Doe", { email: "jane@example.com", status: "registered" }), {
      ...profile("forked", "Jane", "Doe", { email: "jane@example.com", status: "pending" }),
      role: "applicant",
    });

    const groups = await detectDuplicates();

    expect(groups).toHaveLength(1);
    expect(groups[0].profiles.map((p) => p.id).sort()).toEqual(["existing", "forked"]);
  });

  it("groups profiles with the same normalized name as distance-0 duplicates", async () => {
    profileRows.push(profile("p1", "Jane", "Doe"), profile("p2", "Jane", "Doe"));
    appRows.push(
      { userId: "p1", years: [2025], applicationCount: 1 },
      { userId: "p2", years: [2024], applicationCount: 2 },
    );

    const groups = await detectDuplicates();
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ normalizedName: "jane doe", distance: 0 });
    expect(groups[0].profiles.map((p) => p.id).sort()).toEqual(["p1", "p2"]);
    expect(groups[0].profiles.find((p) => p.id === "p2")?.applicationCount).toBe(2);
  });

  it("groups names that differ only by surrounding whitespace", async () => {
    // Postgres trims before comparing, so these are one person to the real query. A helper that
    // skipped the trim would emit "jane  doe" for the second row and silently report no duplicate.
    profileRows.push(profile("p1", "Jane", "Doe"), profile("p2", " Jane ", " Doe "));

    const groups = await detectDuplicates();
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ normalizedName: "jane doe", distance: 0 });
    expect(groups[0].profiles.map((p) => p.id).sort()).toEqual(["p1", "p2"]);
  });

  it("omits exact-match groups when every pair was dismissed", async () => {
    profileRows.push(profile("p1", "Jane", "Doe"), profile("p2", "Jane", "Doe"));
    dismissedRows.push({ a: "p1", b: "p2" });

    const groups = await detectDuplicates();
    expect(groups).toHaveLength(0);
  });

  it("surfaces fuzzy pairs from SQL and skips distance-0 duplicates already grouped exactly", async () => {
    profileRows.push(profile("p1", "Jon", "Smith"), profile("p2", "John", "Smith"));
    fuzzyRows.push({
      profile_id_a: "p1",
      profile_id_b: "p2",
      name_a: "Jon Smith",
      name_b: "John Smith",
      distance: 1,
    });

    const groups = await detectDuplicates();
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ distance: 1, normalizedName: "Jon Smith / John Smith" });
  });

  it("ignores dismissed fuzzy pairs and sorts closer matches first", async () => {
    profileRows.push(
      profile("a1", "Amy", "Lee"),
      profile("a2", "Ana", "Lee"),
      profile("b1", "Bob", "Jones"),
      profile("b2", "Rob", "Jones"),
    );
    fuzzyRows.push(
      {
        profile_id_a: "b1",
        profile_id_b: "b2",
        name_a: "Bob Jones",
        name_b: "Rob Jones",
        distance: 2,
      },
      {
        profile_id_a: "a1",
        profile_id_b: "a2",
        name_a: "Amy Lee",
        name_b: "Ana Lee",
        distance: 1,
      },
    );
    dismissedRows.push({ a: "a1", b: "a2" });

    const groups = await detectDuplicates();
    expect(groups).toHaveLength(1);
    expect(groups[0].distance).toBe(2);
    expect(groups[0].profiles.map((p) => p.id).sort()).toEqual(["b1", "b2"]);
  });
});
