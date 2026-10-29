import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { organizations } from "./organizations";

/** Canonical operational events, distinct from public bm_events. See ADR-128. */
export const events = pgTable(
  "events",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    slug: text().notNull(),
    name: text().notNull(),
    description: text(),
    location: text(),
    status: text().default("draft").notNull(),
    startDate: date("start_date"),
    endDate: date("end_date"),
    timezone: text(),
    registrationMode: text("registration_mode").default("open").notNull(),
    registrationOpensAt: timestamp("registration_opens_at", { withTimezone: true, mode: "string" }),
    registrationClosesAt: timestamp("registration_closes_at", { withTimezone: true, mode: "string" }),
    capacity: integer(),
    preset: text(),
    featureOverrides: jsonb("feature_overrides").$type<Record<string, boolean>>().default({}).notNull(),
    referenceSource: text("reference_source"),
    referenceId: text("reference_id"),
    sourceEventId: uuid("source_event_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true, mode: "string" }),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    unique("events_org_id_id_key").on(table.orgId, table.id),
    unique("events_org_slug_key").on(table.orgId, table.slug),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "events_org_id_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.sourceEventId],
      foreignColumns: [table.orgId, table.id],
      name: "events_source_event_same_org_fkey",
    }),
    index("events_org_status_start_idx").on(table.orgId, table.status, table.startDate),
    check("events_slug_check", sql`slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 80`),
    check("events_name_check", sql`length(btrim(name)) BETWEEN 1 AND 200`),
    check("events_status_check", sql`status IN ('draft', 'published', 'archived')`),
    check("events_dates_check", sql`start_date IS NULL OR end_date IS NULL OR start_date <= end_date`),
    check("events_timezone_check", sql`timezone IS NULL OR public.is_valid_event_timezone(timezone)`),
    check(
      "events_published_metadata_check",
      sql`status <> 'published' OR (start_date IS NOT NULL AND end_date IS NOT NULL AND timezone IS NOT NULL)`,
    ),
    check("events_registration_mode_check", sql`registration_mode IN ('open', 'approval', 'invite_only')`),
    check(
      "events_registration_window_check",
      sql`registration_opens_at IS NULL OR registration_closes_at IS NULL OR registration_opens_at <= registration_closes_at`,
    ),
    check("events_capacity_check", sql`capacity IS NULL OR capacity > 0`),
    check(
      "events_feature_overrides_check",
      sql`jsonb_typeof(feature_overrides) = 'object' AND NOT jsonb_path_exists(feature_overrides, '$.* ? (@.type() != "boolean")')`,
    ),
    check("events_reference_check", sql`(reference_source IS NULL) = (reference_id IS NULL)`),
    check("events_source_not_self_check", sql`source_event_id IS DISTINCT FROM id`),
    pgPolicy("events_select_admin", {
      for: "select",
      to: ["authenticated"],
      using: sql`public.current_is_org_admin(org_id)`,
    }),
  ],
).enableRLS();

export const eventPhases = pgTable(
  "event_phases",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id").notNull(),
    key: text().notNull(),
    label: text().notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("event_phases_org_event_id_key").on(table.orgId, table.eventId, table.id),
    unique("event_phases_event_key_key").on(table.orgId, table.eventId, table.key),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "event_phases_event_same_org_fkey",
    }),
    check("event_phases_key_check", sql`key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(key) <= 80`),
    check("event_phases_label_check", sql`length(btrim(label)) BETWEEN 1 AND 120`),
    check("event_phases_dates_check", sql`start_date <= end_date`),
    pgPolicy("event_phases_select_admin", {
      for: "select",
      to: ["authenticated"],
      using: sql`public.current_is_org_admin(org_id)`,
    }),
  ],
).enableRLS();
