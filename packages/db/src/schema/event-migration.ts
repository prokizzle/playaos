import { sql } from "drizzle-orm";
import { check, foreignKey, integer, pgPolicy, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { eventParticipations } from "./event-participation";
import { events } from "./events";
import { organizations } from "./organizations";

/** Server-only source-to-target ledger; unresolved rows are cutover blockers, not dropped data. */
export const eventMigrationMappings = pgTable(
  "event_migration_mappings",
  {
    sourceTable: text("source_table").notNull(),
    sourceKey: text("source_key").notNull(),
    orgId: uuid("org_id").notNull(),
    targetTable: text("target_table").notNull(),
    targetEventId: uuid("target_event_id"),
    targetParticipationEventId: uuid("target_participation_event_id"),
    targetParticipationId: uuid("target_participation_id"),
    status: text().notNull(),
    blockingReason: text("blocking_reason"),
    sourceFingerprint: text("source_fingerprint").notNull(),
    /** `lifecycle` once the camp-year lifecycle wrote the row; the backfill then never writes it. */
    owner: text().default("backfill").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.sourceTable, table.orgId, table.sourceKey] }),
    pgPolicy("event_migration_mappings_deny_browser", {
      for: "all",
      to: ["anon", "authenticated"],
      using: sql`public.current_org_id() IS NOT NULL AND false`,
      withCheck: sql`public.current_org_id() IS NOT NULL AND false`,
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "event_migration_mappings_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.targetEventId],
      foreignColumns: [events.orgId, events.id],
      name: "event_migration_mappings_event_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.targetParticipationEventId, table.targetParticipationId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.id],
      name: "event_migration_mappings_participation_fkey",
    }),
    check("event_migration_mappings_target_table_check", sql`target_table IN ('events', 'event_participations')`),
    check("event_migration_mappings_status_check", sql`status IN ('mapped', 'unresolved', 'excluded')`),
    check(
      "event_migration_mappings_target_check",
      sql`(status = 'excluded' AND target_event_id IS NULL AND target_participation_event_id IS NULL AND target_participation_id IS NULL) OR (status = 'unresolved' AND target_table = 'events' AND target_event_id IS NOT NULL AND target_participation_event_id IS NULL AND target_participation_id IS NULL) OR (status = 'unresolved' AND target_event_id IS NULL AND target_participation_event_id IS NULL AND target_participation_id IS NULL) OR (status = 'mapped' AND ((target_table = 'events' AND target_event_id IS NOT NULL AND target_participation_event_id IS NULL AND target_participation_id IS NULL) OR (target_table = 'event_participations' AND target_event_id IS NULL AND target_participation_event_id IS NOT NULL AND target_participation_id IS NOT NULL)))`,
    ),
    check("event_migration_mappings_owner_check", sql`owner IN ('backfill', 'lifecycle')`),
    check(
      "event_migration_mappings_blocker_check",
      sql`(status = 'mapped' AND blocking_reason IS NULL) OR (status IN ('unresolved', 'excluded') AND blocking_reason IS NOT NULL)`,
    ),
  ],
).enableRLS();

/** Typed provenance for the annual camp record that becomes the main event. */
export const legacyCampYearDetails = pgTable(
  "legacy_camp_year_details",
  {
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id").notNull(),
    sourceYear: integer("source_year").notNull(),
    sourceStatus: text("source_status").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }),
    finalizedAt: timestamp("finalized_at", { withTimezone: true, mode: "string" }),
    rolledFromYear: integer("rolled_from_year"),
    lessonsLearned: text("lessons_learned"),
    sourceCreatedAt: timestamp("source_created_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.eventId] }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "legacy_camp_year_details_event_fkey",
    }).onDelete("cascade"),
    check("legacy_camp_year_details_source_status_check", sql`source_status IN ('planning', 'active', 'finalized')`),
    pgPolicy("legacy_camp_year_details_admin_select", {
      for: "select",
      to: ["authenticated"],
      using: sql`public.current_is_org_admin(org_id)`,
    }),
  ],
).enableRLS();
