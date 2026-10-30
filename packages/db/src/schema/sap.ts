import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  pgPolicy,
  pgTable,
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
 * SAP domain tables — prefer `@playa-os/db/schema/sap`.
 * See ADR-064.
 */

export const sapAllocations = pgTable(
  "sap_allocations",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    year: integer(),
    totalAllocated: integer("total_allocated").default(0).notNull(),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id"),
  },
  (table) => [
    index("idx_sap_allocations_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "sap_allocations_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "sap_allocations_event_same_org_fkey",
    }),
    uniqueIndex("sap_allocations_legacy_org_year_key").on(table.orgId, table.year).where(sql`${table.eventId} IS NULL`),
    uniqueIndex("sap_allocations_event_key").on(table.orgId, table.eventId).where(sql`${table.eventId} IS NOT NULL`),
    check("sap_allocations_legacy_year_required", sql`event_id IS NOT NULL OR year IS NOT NULL`),
    pgPolicy("sap_allocations_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const sapAssignments = pgTable(
  "sap_assignments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    year: integer(),
    vehicleDescription: text("vehicle_description"),
    licensePlate: text("license_plate"),
    arrivalDate: date("arrival_date"),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    sapNumber: text("sap_number"),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id"),
  },
  (table) => [
    index("idx_sap_assignments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    uniqueIndex("idx_sap_assignments_sap_number")
      .using("btree", table.sapNumber.asc().nullsLast().op("text_ops"))
      .where(sql`(sap_number IS NOT NULL)`),
    index("idx_sap_assignments_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    index("idx_sap_assignments_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "sap_assignments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "sap_assignments_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.userId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "sap_assignments_user_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId, table.userId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "sap_assignments_participant_same_event_fkey",
    }).onDelete("cascade"),
    uniqueIndex("sap_assignments_legacy_user_year_key")
      .on(table.orgId, table.userId, table.year)
      .where(sql`${table.eventId} IS NULL`),
    uniqueIndex("sap_assignments_event_user_key")
      .on(table.orgId, table.eventId, table.userId)
      .where(sql`${table.eventId} IS NOT NULL`),
    check("sap_assignments_legacy_year_required", sql`event_id IS NOT NULL OR year IS NOT NULL`),
    pgPolicy("sap_assignments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const sapDayAllocations = pgTable(
  "sap_day_allocations",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    year: integer(),
    accessDate: date("access_date").notNull(),
    slotsAvailable: integer("slots_available").default(0).notNull(),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id"),
  },
  (table) => [
    index("idx_sap_day_allocations_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_sap_day_allocations_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "sap_day_allocations_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "sap_day_allocations_event_same_org_fkey",
    }),
    uniqueIndex("sap_day_allocations_legacy_org_year_date_key")
      .on(table.orgId, table.year, table.accessDate)
      .where(sql`${table.eventId} IS NULL`),
    uniqueIndex("sap_day_allocations_event_date_key")
      .on(table.orgId, table.eventId, table.accessDate)
      .where(sql`${table.eventId} IS NOT NULL`),
    check("sap_day_allocations_legacy_year_required", sql`event_id IS NOT NULL OR year IS NOT NULL`),
    pgPolicy("sap_day_allocations_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);
