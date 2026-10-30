import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { events } from "./events";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Admin teams domain tables — prefer `@playa-os/db/schema/admin-teams`.
 * See ADR-064.
 */

export const adminTeams = pgTable(
  "admin_teams",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    eventId: uuid("event_id"),
    name: text().notNull(),
    year: integer().notNull(),
    description: text(),
    responsibilities: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_admin_teams_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_admin_teams_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "admin_teams_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "admin_teams_event_same_org_fkey",
    }),
    unique("admin_teams_org_id_id_key").on(table.orgId, table.id),
    unique("admin_teams_org_event_id_key").on(table.orgId, table.eventId, table.id),
    pgPolicy("admin_teams_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const adminTeamMembers = pgTable(
  "admin_team_members",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    teamId: uuid("team_id").notNull(),
    userId: uuid("user_id").notNull(),
    role: text().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_admin_team_members_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_admin_team_members_team_id").using("btree", table.teamId.asc().nullsLast().op("uuid_ops")),
    index("idx_admin_team_members_user_id").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "admin_team_members_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.teamId],
      foreignColumns: [adminTeams.id],
      name: "admin_team_members_team_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.teamId],
      foreignColumns: [adminTeams.orgId, adminTeams.id],
      name: "admin_team_members_team_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "admin_team_members_user_id_fkey",
    }),
    unique("admin_team_members_team_id_user_id_key").on(table.teamId, table.userId),
    pgPolicy("admin_team_members_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("admin_team_members_role_check", sql`role = ANY (ARRAY['lead'::text, 'member'::text])`),
  ],
);
