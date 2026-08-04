import { sql } from "drizzle-orm";
import {
  boolean,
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

import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Meetings domain tables — prefer `@playa-os/db/schema/meetings`.
 * See ADR-064.
 */

export const meetings = pgTable(
  "meetings",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    year: integer().default(sql`EXTRACT(year FROM now())`).notNull(),
    title: text().notNull(),
    description: text(),
    isMandatory: boolean("is_mandatory").default(false).notNull(),
    targetGroup: text("target_group").default("all_members").notNull(),
    createdBy: uuid("created_by"),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_meetings_created_by").using("btree", table.createdBy.asc().nullsLast().op("uuid_ops")),
    index("idx_meetings_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_meetings_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [profiles.id],
      name: "meetings_created_by_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "meetings_org_id_organizations_id_fk",
    }),
    pgPolicy("meetings_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const meetingDateOptions = pgTable(
  "meeting_date_options",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    meetingId: uuid("meeting_id").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true, mode: "string" }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true, mode: "string" }),
    location: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_meeting_date_options_meeting").using("btree", table.meetingId.asc().nullsLast().op("uuid_ops")),
    index("idx_meeting_date_options_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.meetingId],
      foreignColumns: [meetings.id],
      name: "meeting_date_options_meeting_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "meeting_date_options_org_id_organizations_id_fk",
    }),
    pgPolicy("meeting_date_options_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const meetingRsvps = pgTable(
  "meeting_rsvps",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    meetingId: uuid("meeting_id").notNull(),
    dateOptionId: uuid("date_option_id").notNull(),
    userId: uuid("user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_meeting_rsvps_date_option").using("btree", table.dateOptionId.asc().nullsLast().op("uuid_ops")),
    index("idx_meeting_rsvps_meeting").using("btree", table.meetingId.asc().nullsLast().op("uuid_ops")),
    index("idx_meeting_rsvps_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_meeting_rsvps_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.dateOptionId],
      foreignColumns: [meetingDateOptions.id],
      name: "meeting_rsvps_date_option_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.meetingId],
      foreignColumns: [meetings.id],
      name: "meeting_rsvps_meeting_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "meeting_rsvps_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "meeting_rsvps_user_id_fkey",
    }).onDelete("cascade"),
    unique("meeting_rsvps_meeting_id_user_id_key").on(table.meetingId, table.userId),
    pgPolicy("meeting_rsvps_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);
