import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Member tags/groups domain — prefer `@playa-os/db/schema/member-tags-groups`.
 * See ADR-064.
 */

export const memberTags = pgTable(
  "member_tags",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    description: text(),
    color: text().default("neutral"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_member_tags_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_tags_org_id_organizations_id_fk",
    }),
    unique("member_tags_org_id_name_key").on(table.orgId, table.name),
    // Supports the composite FK from member_tag_assignments (PLA-1021) —
    // memberTagAssignments must reference a tag row that belongs to the
    // same org, not just any tag id.
    unique("member_tags_org_id_id_key").on(table.orgId, table.id),
    pgPolicy("member_tags_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const memberTagAssignments = pgTable(
  "member_tag_assignments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    tagId: uuid("tag_id").notNull(),
    assignedBy: uuid("assigned_by"),
    assignedAt: timestamp("assigned_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_member_tag_assignments_assigned_by").using("btree", table.assignedBy.asc().nullsLast().op("uuid_ops")),
    index("idx_member_tag_assignments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_tag_assignments_tag").using("btree", table.tagId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_tag_assignments_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.assignedBy],
      foreignColumns: [profiles.id],
      name: "member_tag_assignments_assigned_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_tag_assignments_org_id_organizations_id_fk",
    }),
    // Composite FK (PLA-1021): a tag_id alone doesn't guarantee the tag
    // belongs to the same org as this assignment row — reference (org_id,
    // tag_id) against member_tags' (org_id, id) unique key instead.
    foreignKey({
      columns: [table.orgId, table.tagId],
      foreignColumns: [memberTags.orgId, memberTags.id],
      name: "member_tag_assignments_org_id_tag_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "member_tag_assignments_user_id_fkey",
    }).onDelete("cascade"),
    unique("member_tag_assignments_user_id_tag_id_key").on(table.userId, table.tagId),
    pgPolicy("member_tag_assignments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const memberGroups = pgTable(
  "member_groups",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    name: text(),
    leaderProfileId: uuid("leader_profile_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_member_groups_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_groups_leader").using("btree", table.leaderProfileId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_groups_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.leaderProfileId],
      foreignColumns: [profiles.id],
      name: "member_groups_leader_profile_id_fkey",
    }).onDelete("set null"),
    // Supports the composite FK from member_group_members (PLA-1021) — same
    // shape as member_tags_org_id_id_key.
    unique("member_groups_org_id_id_key").on(table.orgId, table.id),
    pgPolicy("member_groups_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const memberGroupMembers = pgTable(
  "member_group_members",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    groupId: uuid("group_id").notNull(),
    profileId: uuid("profile_id").notNull(),
    role: text().default("member").notNull(),
    invitedBy: uuid("invited_by"),
    status: text().default("pending").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_member_group_members_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_group_members_group").using("btree", table.groupId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_group_members_profile").using("btree", table.profileId.asc().nullsLast().op("uuid_ops")),
    // A profile can be an ACTIVE member of at most one group per org.
    uniqueIndex("member_group_members_one_active_per_member")
      .on(table.orgId, table.profileId)
      .where(sql`(status = 'active'::text)`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_group_members_org_id_fkey",
    }).onDelete("cascade"),
    // Composite FK (PLA-1021): a group_id alone doesn't guarantee the group
    // belongs to the same org as this membership row — reference (org_id,
    // group_id) against member_groups' (org_id, id) unique key instead.
    foreignKey({
      columns: [table.orgId, table.groupId],
      foreignColumns: [memberGroups.orgId, memberGroups.id],
      name: "member_group_members_org_id_group_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.profileId],
      foreignColumns: [profiles.id],
      name: "member_group_members_profile_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.invitedBy],
      foreignColumns: [profiles.id],
      name: "member_group_members_invited_by_fkey",
    }).onDelete("set null"),
    unique("member_group_members_group_id_profile_id_key").on(table.groupId, table.profileId),
    pgPolicy("member_group_members_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("member_group_members_role_check", sql`role = ANY (ARRAY['leader'::text, 'member'::text])`),
    check(
      "member_group_members_status_check",
      sql`status = ANY (ARRAY['pending'::text, 'active'::text, 'declined'::text])`,
    ),
  ],
);
