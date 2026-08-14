import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { memberGroupMembers, memberGroups, memberTagAssignments, memberTags } from "../schema/member-tags-groups";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260812200000_pla1021_org_scoped_tag_group_fks.sql";
const VALIDATE_RELATIVE = "supabase/migrations/20260812200001_pla1021_validate_org_scoped_tag_group_fks.sql";

function resolveMigrationPath(relative: string): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const candidate = resolve(dir, relative);
    if (existsSync(candidate)) {
      return candidate;
    }
    dir = dirname(dir);
  }
  throw new Error(`Could not locate ${relative} from ${process.cwd()}`);
}

const migrationSql = readFileSync(resolveMigrationPath(MIGRATION_RELATIVE), "utf8");
const validateSql = readFileSync(resolveMigrationPath(VALIDATE_RELATIVE), "utf8");

/**
 * PLA-1021: member_tag_assignments and member_group_members must reference
 * tags/groups that belong to the same org — not just any row with a matching id.
 * Static audit keeps migration SQL and Drizzle schema in sync after db:pull.
 */
describe("PLA-1021 org-scoped tag/group composite FKs", () => {
  it("migration adds org-scoped unique keys on parent tables", () => {
    expect(migrationSql).toMatch(/member_tags_org_id_id_key\s+unique\s*\(\s*org_id\s*,\s*id\s*\)/i);
    expect(migrationSql).toMatch(/member_groups_org_id_id_key\s+unique\s*\(\s*org_id\s*,\s*id\s*\)/i);
  });

  it("migration replaces single-column tag/group FKs with composite org-scoped FKs", () => {
    expect(migrationSql).toMatch(/drop constraint member_tag_assignments_tag_id_fkey/i);
    expect(migrationSql).toMatch(
      /member_tag_assignments_org_id_tag_id_fkey[\s\S]*foreign key\s*\(\s*org_id\s*,\s*tag_id\s*\)\s*references\s*public\.member_tags\s*\(\s*org_id\s*,\s*id\s*\)/i,
    );
    expect(migrationSql).toMatch(/drop constraint member_group_members_group_id_fkey/i);
    expect(migrationSql).toMatch(
      /member_group_members_org_id_group_id_fkey[\s\S]*foreign key\s*\(\s*org_id\s*,\s*group_id\s*\)\s*references\s*public\.member_groups\s*\(\s*org_id\s*,\s*id\s*\)/i,
    );
  });

  it("validates both FKs in a follow-up migration", () => {
    expect(validateSql).toMatch(/validate constraint member_tag_assignments_org_id_tag_id_fkey/i);
    expect(validateSql).toMatch(/validate constraint member_group_members_org_id_group_id_fkey/i);
  });

  it("Drizzle schema declares matching parent unique keys", () => {
    const tagUniques = getTableConfig(memberTags).uniqueConstraints.map((c) => c.name);
    const groupUniques = getTableConfig(memberGroups).uniqueConstraints.map((c) => c.name);

    expect(tagUniques).toContain("member_tags_org_id_id_key");
    expect(groupUniques).toContain("member_groups_org_id_id_key");
  });

  it("Drizzle schema declares composite FKs on assignments and memberships", () => {
    const tagAssignmentFks = getTableConfig(memberTagAssignments).foreignKeys.map((fk) => fk.getName());
    const groupMemberFks = getTableConfig(memberGroupMembers).foreignKeys.map((fk) => fk.getName());

    expect(tagAssignmentFks).toContain("member_tag_assignments_org_id_tag_id_fkey");
    expect(groupMemberFks).toContain("member_group_members_org_id_group_id_fkey");
    expect(tagAssignmentFks).not.toContain("member_tag_assignments_tag_id_fkey");
    expect(groupMemberFks).not.toContain("member_group_members_group_id_fkey");
  });
});
