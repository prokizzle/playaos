import { type SQL, sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { organizations } from "./organizations";
import { tsvector } from "./tsvector";
import { vector512 } from "./vector";

/**
 * BM sync domain tables — prefer `@playa-os/db/schema/bm-sync`.
 * See ADR-064.
 */

export const bmCamps = pgTable(
  "bm_camps",
  {
    uid: text().notNull(),
    year: integer().notNull(),
    name: text().notNull(),
    description: text(),
    hometown: text(),
    landmark: text(),
    url: text(),
    contactEmail: text("contact_email"),
    acceptingCampers: boolean("accepting_campers").default(false).notNull(),
    location: jsonb(),
    locationString: text("location_string"),
    images: jsonb(),
    claimedByOrgId: uuid("claimed_by_org_id"),
    syncedAt: timestamp("synced_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', coalesce(name, '')), 'A') || setweight(to_tsvector('english', coalesce(description, '')), 'B') || setweight(to_tsvector('english', coalesce(hometown, '')), 'C')`,
    ),
  },
  (table) => [
    index("idx_bm_camps_accepting")
      .using("btree", table.year.asc().nullsLast().op("int4_ops"))
      .where(sql`accepting_campers`),
    index("idx_bm_camps_search").using("gin", table.year, table.searchVector),
    index("idx_bm_camps_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.claimedByOrgId],
      foreignColumns: [organizations.id],
      name: "bm_camps_claimed_by_org_id_fkey",
    }).onDelete("set null"),
    primaryKey({ columns: [table.uid, table.year], name: "bm_camps_pkey" }),
    pgPolicy("bm_camps_select", { as: "permissive", for: "select", to: ["public"], using: sql`true` }),
  ],
);

export const bmArt = pgTable(
  "bm_art",
  {
    uid: text().notNull(),
    year: integer().notNull(),
    name: text().notNull(),
    artist: text(),
    description: text(),
    hometown: text(),
    category: text(),
    program: text(),
    url: text(),
    contactEmail: text("contact_email"),
    donationLink: text("donation_link"),
    location: jsonb(),
    locationString: text("location_string"),
    images: jsonb(),
    guidedTours: boolean("guided_tours").default(false).notNull(),
    selfGuidedTourMap: boolean("self_guided_tour_map").default(false).notNull(),
    needsVolunteers: boolean("needs_volunteers").default(false).notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', coalesce(name, '')), 'A') || setweight(to_tsvector('english', coalesce(artist, '')), 'B') || setweight(to_tsvector('english', coalesce(description, '')), 'C')`,
    ),
  },
  (table) => [
    index("idx_bm_art_search").using("gin", table.year, table.searchVector),
    index("idx_bm_art_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    primaryKey({ columns: [table.uid, table.year], name: "bm_art_pkey" }),
    pgPolicy("bm_art_select", { as: "permissive", for: "select", to: ["public"], using: sql`true` }),
  ],
);

export const bmEvents = pgTable(
  "bm_events",
  {
    uid: text().notNull(),
    year: integer().notNull(),
    eventId: integer("event_id"),
    title: text().notNull(),
    slug: text(),
    description: text(),
    printDescription: text("print_description"),
    eventType: jsonb("event_type"),
    occurrenceSet: jsonb("occurrence_set").default([]).notNull(),
    allDay: boolean("all_day").default(false).notNull(),
    checkLocation: boolean("check_location").default(false).notNull(),
    otherLocation: text("other_location"),
    url: text(),
    contact: text(),
    hostedByCampUid: text("hosted_by_camp_uid"),
    locatedAtArtUid: text("located_at_art_uid"),
    syncedAt: timestamp("synced_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(description, '')), 'B') || setweight(to_tsvector('english', coalesce(print_description, '')), 'C')`,
    ),
  },
  (table) => [
    index("idx_bm_events_art").using(
      "btree",
      table.locatedAtArtUid.asc().nullsLast().op("text_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    index("idx_bm_events_camp").using(
      "btree",
      table.hostedByCampUid.asc().nullsLast().op("text_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    index("idx_bm_events_search").using("gin", table.year, table.searchVector),
    index("idx_bm_events_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    primaryKey({ columns: [table.uid, table.year], name: "bm_events_pkey" }),
    pgPolicy("bm_events_select", { as: "permissive", for: "select", to: ["public"], using: sql`true` }),
  ],
);

export const bmOccurrences = pgTable(
  "bm_occurrences",
  {
    eventUid: text("event_uid").notNull(),
    year: integer("year").notNull(),
    startTime: timestamp("start_time", { withTimezone: true, mode: "string" }).notNull(),
    endTime: timestamp("end_time", { withTimezone: true, mode: "string" }).notNull(),
    date: date("date").notNull(),
  },
  (table) => [
    // PK (event_uid, year, start_time) already covers (event_uid, year) lookups.
    index("idx_bm_occurrences_date").using("btree", table.date.asc().nullsLast()),
    index("idx_bm_occurrences_year_date").using("btree", table.year.asc().nullsLast(), table.date.asc().nullsLast()),
    foreignKey({
      columns: [table.eventUid, table.year],
      foreignColumns: [bmEvents.uid, bmEvents.year],
      name: "bm_occurrences_event_fk",
    }).onDelete("cascade"),
    primaryKey({ columns: [table.eventUid, table.year, table.startTime], name: "bm_occurrences_pkey" }),
    pgPolicy("bm_occurrences_select", { as: "permissive", for: "select", to: ["public"], using: sql`true` }),
  ],
);

export const bmSyncRuns = pgTable(
  "bm_sync_runs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    resource: text().notNull(),
    year: integer().notNull(),
    status: text().default("running").notNull(),
    rowsUpserted: integer("rows_upserted"),
    httpStatus: integer("http_status"),
    error: text(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    index("idx_bm_sync_runs_latest").using(
      "btree",
      table.resource.asc().nullsLast().op("text_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
      table.startedAt.desc().nullsFirst().op("timestamptz_ops"),
    ),
    check("bm_sync_runs_resource_check", sql`resource = ANY (ARRAY['camp'::text, 'art'::text, 'event'::text])`),
    check("bm_sync_runs_status_check", sql`status = ANY (ARRAY['running'::text, 'success'::text, 'failed'::text])`),
  ],
);

export const bmEmbeddings = pgTable(
  "bm_embeddings",
  {
    resource: text().notNull(),
    uid: text().notNull(),
    year: integer().notNull(),
    contentHash: text("content_hash").notNull(),
    embeddingModel: text("embedding_model").notNull(),
    embedding: vector512().notNull(),
    embeddedAt: timestamp("embedded_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_bm_embeddings_resource_year").using(
      "btree",
      table.resource.asc().nullsLast().op("text_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    primaryKey({ columns: [table.resource, table.uid, table.year], name: "bm_embeddings_pkey" }),
    check("bm_embeddings_resource_check", sql`resource = ANY (ARRAY['camp'::text, 'art'::text, 'event'::text])`),
  ],
).enableRLS();

export const bmEmbeddingRuns = pgTable(
  "bm_embedding_runs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    resource: text().notNull(),
    year: integer().notNull(),
    status: text().default("running").notNull(),
    rowsEmbedded: integer("rows_embedded"),
    error: text(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    index("idx_bm_embedding_runs_latest").using(
      "btree",
      table.resource.asc().nullsLast().op("text_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
      table.startedAt.desc().nullsFirst().op("timestamptz_ops"),
    ),
    check("bm_embedding_runs_resource_check", sql`resource = ANY (ARRAY['camp'::text, 'art'::text, 'event'::text])`),
    check(
      "bm_embedding_runs_status_check",
      sql`status = ANY (ARRAY['running'::text, 'success'::text, 'failed'::text])`,
    ),
  ],
).enableRLS();

export const migrationIdMap = pgTable(
  "migration_id_map",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    sourceTable: text("source_table").notNull(),
    sourceUuid: text("source_uuid").notNull(),
    targetId: uuid("target_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("migration_id_map_org_source_table_idx").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.sourceTable.asc().nullsLast().op("text_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "migration_id_map_org_id_fkey",
    }).onDelete("cascade"),
    unique("migration_id_map_org_source_unique").on(table.orgId, table.sourceTable, table.sourceUuid),
  ],
);

/**
 * Platform importer runs and finalizes, one row each (playa-0i3qp.11.5.13). At most one 'running'
 * row per org is the import lease. Server-only: RLS on with no policy, and every client role revoked
 * (20261112153000_migration_runs.sql). Indexes use the type-default operator classes, as prod does.
 */
export const migrationRuns = pgTable(
  "migration_runs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    kind: text().notNull(),
    year: integer(),
    holder: text().notNull(),
    status: text().default("running").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true, mode: "string" }),
    summary: jsonb(),
  },
  (table) => [
    uniqueIndex("migration_runs_one_running_per_org")
      .using("btree", table.orgId.asc().nullsLast())
      .where(sql`(status = 'running'::text)`),
    index("migration_runs_org_started_idx").using(
      "btree",
      table.orgId.asc().nullsLast(),
      table.startedAt.desc().nullsFirst(),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "migration_runs_org_id_fkey",
    }).onDelete("cascade"),
    check("migration_runs_ended", sql`(status = 'running'::text) = (ended_at IS NULL)`),
    check("migration_runs_holder_check", sql`(length(holder) >= 1) AND (length(holder) <= 200)`),
    check("migration_runs_kind_check", sql`kind = ANY (ARRAY['import'::text, 'finalize'::text])`),
    check(
      "migration_runs_status_check",
      sql`status = ANY (ARRAY['running'::text, 'done'::text, 'failed'::text, 'expired'::text])`,
    ),
    check("migration_runs_summary_object", sql`(summary IS NULL) OR (jsonb_typeof(summary) = 'object'::text)`),
    check("migration_runs_year_kind", sql`(kind = 'finalize'::text) = (year IS NOT NULL)`),
    // RLS on and no policy (server-only via dbAdmin); `.enableRLS()` keeps the schema matching the migration.
  ],
).enableRLS();
