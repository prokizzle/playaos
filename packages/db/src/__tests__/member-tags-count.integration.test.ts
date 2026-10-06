/**
 * Runtime coverage for member-tag count tenant scoping. A tag in Org A has no
 * assignments, one valid Org A assignment, and one Org A assignment pointing
 * at an Org B profile. Only the valid member may contribute to the count.
 * Runs under `pnpm test:rls` against the disposable local Supabase database.
 */

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { listMemberTagAssignments, listMemberTagsWithMemberCount } from "../queries/member-tags";
import { randomUUID } from "node:crypto";

const hasDatabase = !!process.env.DATABASE_URL && !!process.env.REQUIRE_RLS_TESTS;

describe.skipIf(!hasDatabase)("member tag counts are tenant-scoped (integration)", () => {
  it("counts valid members, keeps unassigned tags at zero, and excludes foreign-org profiles", async () => {
    const orgA = randomUUID();
    const orgB = randomUUID();
    const memberA = randomUUID();
    const memberB = randomUUID();
    const emptyTag = randomUUID();
    const assignedTag = randomUUID();

    try {
      await dbAdmin.execute(sql`INSERT INTO organizations (id, name, slug) VALUES
        (${orgA}, 'Tag count test A', ${`tag-count-a-${orgA}`}),
        (${orgB}, 'Tag count test B', ${`tag-count-b-${orgB}`})`);
      await dbAdmin.execute(sql`INSERT INTO profiles (id, org_id, referral_code) VALUES
        (${memberA}, ${orgA}, ${`tag${memberA.slice(0, 8)}`}),
        (${memberB}, ${orgB}, ${`tag${memberB.slice(0, 8)}`})`);
      await dbAdmin.execute(sql`INSERT INTO member_tags (id, org_id, name) VALUES
        (${emptyTag}, ${orgA}, 'Unassigned'),
        (${assignedTag}, ${orgA}, 'Assigned')`);
      await dbAdmin.execute(sql`INSERT INTO member_tag_assignments (org_id, tag_id, user_id) VALUES
        (${orgA}, ${assignedTag}, ${memberA}),
        (${orgA}, ${assignedTag}, ${memberB})`);

      const tags = await listMemberTagsWithMemberCount(orgA);
      expect(tags.find((tag) => tag.id === emptyTag)?.memberCount).toBe(0);
      expect(tags.find((tag) => tag.id === assignedTag)?.memberCount).toBe(1);

      const assignments = await listMemberTagAssignments(orgA);
      expect(assignments.map(({ memberId, tagId }) => ({ memberId, tagId }))).toEqual([
        { memberId: memberA, tagId: assignedTag },
      ]);
    } finally {
      await dbAdmin.execute(sql`DELETE FROM member_tag_assignments WHERE org_id IN (${orgA}, ${orgB})`);
      await dbAdmin.execute(sql`DELETE FROM member_tags WHERE org_id IN (${orgA}, ${orgB})`);
      await dbAdmin.execute(sql`DELETE FROM profiles WHERE id IN (${memberA}, ${memberB})`);
      await dbAdmin.execute(sql`DELETE FROM organizations WHERE id IN (${orgA}, ${orgB})`);
    }
  });
});
