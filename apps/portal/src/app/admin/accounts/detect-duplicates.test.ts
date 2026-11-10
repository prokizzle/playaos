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
  overrides?: Partial<{ email: string | null; status: string | null; orgId: string }>,
) {
  const email = overrides?.email === undefined ? `${id}@example.com` : overrides.email;
  return {
    id,
    orgId: overrides?.orgId ?? "org-1",
    firstName,
    lastName,
    email,
    status: overrides?.status ?? "active",
    role: "member",
    supabaseUserId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    // Mirrors the production expression exactly:
    // `lower(trim(first_name) || ' ' || trim(last_name))` (detect-duplicates.ts:52).
    // Without the trim, a padded name would group here but not in Postgres.
    normalizedName: `${firstName.trim()} ${lastName.trim()}`.toLowerCase(),
    // Mirrors `nullif(lower(trim(email)), '')`.
    normalizedEmail: email?.trim().toLowerCase() || null,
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

  describe("same email (playa-0i3qp.11.77)", () => {
    it("groups profiles that share an email case-insensitively under different names", async () => {
      // An anonymous embed resubmit under another name forks a profile with the same email.
      profileRows.push(
        profile("p1", "Jane", "Doe", { email: "Jane@Example.com" }),
        profile("p2", "Janie", "Smith", { email: " jane@example.com " }),
        profile("p3", "Bob", "Jones"),
      );

      const groups = await detectDuplicates();
      expect(groups).toHaveLength(1);
      expect(groups[0]).toMatchObject({ matchedBy: "email", distance: 0, normalizedName: "jane@example.com" });
      expect(groups[0].profiles.map((p) => p.id).sort()).toEqual(["p1", "p2"]);
    });

    it("never groups the same email across orgs", async () => {
      profileRows.push(
        profile("p1", "Jane", "Doe", { email: "jane@example.com" }),
        profile("x1", "Janie", "Smith", { email: "jane@example.com", orgId: "org-2" }),
      );

      const groups = await detectDuplicates();
      expect(groups).toHaveLength(0);
    });

    it("ignores missing and blank emails", async () => {
      profileRows.push(
        profile("p1", "Jane", "Doe", { email: null }),
        profile("p2", "Bob", "Jones", { email: null }),
        profile("p3", "Amy", "Lee", { email: "  " }),
        profile("p4", "Ana", "Kim", { email: "" }),
      );

      expect(await detectDuplicates()).toHaveLength(0);
    });

    it("does not repeat a pair the name match already reported", async () => {
      profileRows.push(
        profile("p1", "Jane", "Doe", { email: "jane@example.com" }),
        profile("p2", "Jane", "Doe", { email: "JANE@example.com" }),
      );

      const groups = await detectDuplicates();
      expect(groups).toHaveLength(1);
      expect(groups[0]).toMatchObject({ matchedBy: "name", normalizedName: "jane doe" });
    });

    it("does not repeat a fuzzy pair as an email group", async () => {
      profileRows.push(
        profile("p1", "Jon", "Smith", { email: "jon@example.com" }),
        profile("p2", "John", "Smith", { email: "jon@example.com" }),
      );
      fuzzyRows.push({
        profile_id_a: "p1",
        profile_id_b: "p2",
        name_a: "Jon Smith",
        name_b: "John Smith",
        distance: 1,
      });

      const groups = await detectDuplicates();
      expect(groups).toHaveLength(1);
      expect(groups[0]).toMatchObject({ matchedBy: "name", distance: 1 });
    });

    it("keeps a dismissed email pair out", async () => {
      profileRows.push(
        profile("p1", "Jane", "Doe", { email: "jane@example.com" }),
        profile("p2", "Janie", "Smith", { email: "jane@example.com" }),
      );
      dismissedRows.push({ a: "p2", b: "p1" });

      expect(await detectDuplicates()).toHaveLength(0);
    });

    /** Each group's profile ids, sorted, for comparing groups without caring about order. */
    function emailGroupIds(groups: Awaited<ReturnType<typeof detectDuplicates>>): string[][] {
      return groups
        .filter((g) => g.matchedBy === "email")
        .map((g) => g.profiles.map((p) => p.id).sort())
        .sort((x, y) => x.join().localeCompare(y.join()));
    }

    it("keeps three profiles with one email as one group when no pair was matched or dismissed", async () => {
      profileRows.push(
        profile("p1", "Jane", "Doe", { email: "jane@example.com" }),
        profile("p2", "Janie", "Smith", { email: "jane@example.com" }),
        profile("p3", "J", "Roe", { email: "jane@example.com" }),
      );

      expect(emailGroupIds(await detectDuplicates())).toEqual([["p1", "p2", "p3"]]);
    });

    it("offers only the pairs a name match did not report when three profiles share an email", async () => {
      // p1 and p2 match by name; p3 shares only the email. The email cards must not re-offer p1/p2.
      profileRows.push(
        profile("p1", "Jane", "Doe", { email: "jane@example.com" }),
        profile("p2", "Jane", "Doe", { email: "jane@example.com" }),
        profile("p3", "Janie", "Smith", { email: "jane@example.com" }),
      );

      const groups = await detectDuplicates();
      expect(groups.filter((g) => g.matchedBy === "name").map((g) => g.profiles.map((p) => p.id).sort())).toEqual([
        ["p1", "p2"],
      ]);
      expect(emailGroupIds(groups)).toEqual([
        ["p1", "p3"],
        ["p2", "p3"],
      ]);
    });

    it("offers only the undismissed pairs when three profiles share an email", async () => {
      profileRows.push(
        profile("p1", "Jane", "Doe", { email: "jane@example.com" }),
        profile("p2", "Janie", "Smith", { email: "jane@example.com" }),
        profile("p3", "J", "Roe", { email: "jane@example.com" }),
      );
      dismissedRows.push({ a: "p3", b: "p1" });

      expect(emailGroupIds(await detectDuplicates())).toEqual([
        ["p1", "p2"],
        ["p2", "p3"],
      ]);
    });

    it("drops a three-profile email group whose every pair was dismissed or matched by name", async () => {
      profileRows.push(
        profile("p1", "Jane", "Doe", { email: "jane@example.com" }),
        profile("p2", "Jane", "Doe", { email: "jane@example.com" }),
        profile("p3", "Janie", "Smith", { email: "jane@example.com" }),
      );
      dismissedRows.push({ a: "p1", b: "p3" }, { a: "p3", b: "p2" });

      expect(emailGroupIds(await detectDuplicates())).toEqual([]);
    });

    it("lists name matches before email-only matches", async () => {
      profileRows.push(
        profile("a1", "Zed", "Zulu"),
        profile("a2", "Zed", "Zulu"),
        profile("b1", "Amy", "Lee", { email: "amy@example.com" }),
        profile("b2", "Ann", "Ray", { email: "amy@example.com" }),
      );

      const groups = await detectDuplicates();
      expect(groups.map((g) => g.matchedBy)).toEqual(["name", "email"]);
    });
  });
});
