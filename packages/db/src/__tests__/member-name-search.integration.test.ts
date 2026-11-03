import { and, eq, ilike, or, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { escapeLikePattern, memberNameSearch } from "../queries/member-name-search";
import { organizations, profiles } from "../schema/schema";
import { randomUUID } from "node:crypto";

const required = process.env.REQUIRE_RLS_TESTS === "1";
if (
  required &&
  (!process.env.DATABASE_URL ||
    !["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(process.env.DATABASE_URL).hostname))
)
  throw new Error("Member name search integration requires an explicitly provisioned local DATABASE_URL");

describe.skipIf(!required)("member name search against PostgreSQL", () => {
  it("matches accents, short names, typos and literal metacharacters without crossing tenants or directory email privacy", async () => {
    const rollback = new Error("member-search-fixture-rollback");
    await expect(
      dbAdmin.transaction(async (tx) => {
        const orgId = randomUUID();
        const otherOrg = randomUUID();
        await tx
          .insert(organizations)
          .values([orgId, otherOrg].map((id) => ({ id, name: "Synthetic name search", slug: `name-search-${id}` })));
        const names = [
          "José Rivera",
          "Jonathan Cunningham",
          "Alexandra Montgomery Fitzgerald Li",
          "Percent%Person",
          "Under_score",
          "Back\\Slash",
          "Zelda",
          "Inbox",
        ];
        const people = names.map((name, index) => ({
          id: randomUUID(),
          orgId,
          firstName: name,
          lastName: "",
          referralCode: randomUUID().replaceAll("-", "").slice(0, 12),
          email: index === 7 ? "hidden-needle@synthetic.test" : `${index}@synthetic.test`,
          playaName: index === 6 ? "Sparkles" : null,
          role: "member",
          status: "active",
          isTestAccount: false,
        }));
        const outsider = {
          ...people[0],
          id: randomUUID(),
          orgId: otherOrg,
          referralCode: randomUUID().replaceAll("-", "").slice(0, 12),
          email: "outside@synthetic.test",
        };
        await tx.insert(profiles).values([...people, outsider]);
        async function search(query: string) {
          return tx
            .select({ id: profiles.id })
            .from(profiles)
            .where(and(eq(profiles.orgId, orgId), memberNameSearch(profiles.name, query)));
        }
        expect((await search("jose")).map((row) => row.id)).toContain(people[0].id);
        expect((await search("JOSÉ")).map((row) => row.id)).toContain(people[0].id);
        expect((await search("Jonathn")).map((row) => row.id)).toContain(people[1].id);
        expect((await search("Li")).map((row) => row.id)).toContain(people[2].id);
        expect((await search("jose")).map((row) => row.id)).not.toContain(outsider.id);
        for (const [query, index] of [
          ["%", 3],
          ["％", 3],
          ["_", 4],
          ["＿", 4],
          ["\\", 5],
          ["＼", 5],
        ] as const)
          expect((await search(query)).map((row) => row.id)).toEqual([people[index].id]);
        expect((await search("Sparkles")).map((row) => row.id)).not.toContain(people[6].id);
        const aliases = await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(
            and(
              eq(profiles.orgId, orgId),
              or(
                memberNameSearch(profiles.name, "Sparkles"),
                ilike(profiles.playaName, `%${escapeLikePattern("Sparkles")}%`),
              ),
            ),
          );
        expect(aliases.map((row) => row.id)).toContain(people[6].id);
        expect((await search("hidden-needle")).map((row) => row.id)).not.toContain(people[7].id);
        const contacts = await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(
            and(
              eq(profiles.orgId, orgId),
              or(memberNameSearch(profiles.name, "hidden-needle"), ilike(profiles.email, "%hidden-needle%")),
            ),
          );
        expect(contacts.map((row) => row.id)).toContain(people[7].id);
        const predicate = and(eq(profiles.orgId, orgId), memberNameSearch(profiles.name, "Li"));
        const [total] = await tx.select({ count: sql<number>`count(*)::int` }).from(profiles).where(predicate);
        expect(total.count).toBe((await search("Li")).length);
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  });
});
