import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { eventParticipations } from "./event-participation";
import { events } from "./events";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Per-camp weekly reminder toggles + send ledger (PLA-1214).
 * Hand-maintained domain module (ADR-064).
 */

export const reminderSettings = pgTable(
  "reminder_settings",
  {
    orgId: uuid("org_id").notNull(),
    type: text().notNull(),
    enabled: boolean().default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.type], name: "reminder_settings_pkey" }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "reminder_settings_org_id_fkey",
    }).onDelete("cascade"),
    check(
      "reminder_settings_type_check",
      sql`type = ANY (ARRAY['payment'::text, 'onboarding'::text, 'documents'::text, 'logistics_undecided'::text, 'photo_avatar'::text, 'photo_fullsize'::text, 'attendance_nudge'::text])`,
    ),
    pgPolicy("reminder_settings_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    pgPolicy("reminder_settings_insert_super_admin", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = reminder_settings.org_id) AND (p.role = 'super_admin'::text)))))`,
    }),
    pgPolicy("reminder_settings_update_super_admin", {
      as: "permissive",
      for: "update",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = reminder_settings.org_id) AND (p.role = 'super_admin'::text)))))`,
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = reminder_settings.org_id) AND (p.role = 'super_admin'::text)))))`,
    }),
  ],
).enableRLS();

export const reminderSends = pgTable(
  "reminder_sends",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    type: text().notNull(),
    profileId: uuid("profile_id").notNull(),
    isoWeek: text("iso_week").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    /** NULL only on legacy rows claimed before event scope (playa-0i3qp.11.4.4). */
    eventId: uuid("event_id"),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "reminder_sends_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.profileId],
      foreignColumns: [profiles.id],
      name: "reminder_sends_profile_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "reminder_sends_event_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId, table.profileId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "reminder_sends_participant_same_event_fkey",
    }).onDelete("cascade"),
    uniqueIndex("reminder_sends_legacy_org_type_profile_week_key")
      .on(table.orgId, table.type, table.profileId, table.isoWeek)
      .where(sql`event_id IS NULL`),
    uniqueIndex("reminder_sends_event_type_profile_week_key")
      .on(table.orgId, table.eventId, table.type, table.profileId, table.isoWeek)
      .where(sql`event_id IS NOT NULL`),
    index("idx_reminder_sends_org_week").using("btree", table.orgId.asc().nullsLast(), table.isoWeek.asc().nullsLast()),
    check(
      "reminder_sends_type_check",
      sql`type = ANY (ARRAY['payment'::text, 'onboarding'::text, 'documents'::text, 'logistics_undecided'::text, 'photo_avatar'::text, 'photo_fullsize'::text, 'attendance_nudge'::text])`,
    ),
    check("reminder_sends_iso_week_check", sql`iso_week ~ '^[0-9]{4}-W[0-9]{2}$'::text`),
    pgPolicy("reminder_sends_select_admin", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id()) AND current_is_org_admin(org_id)`,
    }),
  ],
).enableRLS();
