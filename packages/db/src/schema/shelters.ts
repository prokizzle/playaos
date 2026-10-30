import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  numeric,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { eventParticipations } from "./event-participation";
import { events } from "./events";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Shelter domain tables — prefer `@playa-os/db/schema/shelters` when you only
 * need shelter inventory / assignments. See ADR-064.
 */

export const shelters = pgTable(
  "shelters",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text(),
    shelterType: text("shelter_type").notNull(),
    rvLengthFt: integer("rv_length_ft"),
    rvAmperage: integer("rv_amperage"),
    maxOccupants: integer("max_occupants").default(1),
    mapX: integer("map_x"),
    mapY: integer("map_y"),
    year: integer(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    // Nullable on purpose: the FK is ON DELETE SET NULL, so a shelter outlives the
    // member who owned it. Declaring it NOT NULL made that action impossible and
    // member deletion failed outright (#1664).
    ownerUserId: uuid("owner_user_id"),
    shelterDescription: text("shelter_description"),
    shelterLengthFt: numeric("shelter_length_ft"),
    shelterWidthFt: numeric("shelter_width_ft"),
    shelterHeightFt: numeric("shelter_height_ft"),
    needsPower: boolean("needs_power").default(false),
    needsPumping: boolean("needs_pumping").default(false),
    orgId: uuid("org_id").notNull(),
    rvDuesPayerUserId: uuid("rv_dues_payer_user_id"),
    eventId: uuid("event_id"),
  },
  (table) => [
    index("idx_shelters_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_shelters_owner").using("btree", table.ownerUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_shelters_rv_dues_payer")
      .using("btree", table.rvDuesPayerUserId.asc().nullsLast().op("uuid_ops"))
      .where(sql`(rv_dues_payer_user_id IS NOT NULL)`),
    index("idx_shelters_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    unique("shelters_org_id_id_key").on(table.orgId, table.id),
    unique("shelters_org_event_id_key").on(table.orgId, table.eventId, table.id),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shelters_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.ownerUserId],
      foreignColumns: [profiles.id],
      name: "shelters_owner_user_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.rvDuesPayerUserId],
      foreignColumns: [profiles.id],
      name: "shelters_rv_dues_payer_user_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "shelters_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.ownerUserId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "shelters_owner_participant_same_event_fkey",
    }),
    pgPolicy("shelters_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("shelters_rv_amperage_check", sql`rv_amperage = ANY (ARRAY[30, 50])`),
    check("shelters_legacy_year_required", sql`event_id IS NOT NULL OR year IS NOT NULL`),
    check(
      "shelters_shelter_type_check",
      sql`shelter_type = ANY (ARRAY['rv'::text, 'shiftpod'::text, 'tent'::text, 'hexayurt'::text, 'other'::text, 'car'::text, 'truck'::text, 'van'::text, 'trailer'::text])`,
    ),
  ],
);

export const shelterAssignments = pgTable(
  "shelter_assignments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    shelterId: uuid("shelter_id").notNull(),
    isOwner: boolean("is_owner").default(false),
    status: text().default("confirmed"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    userId: uuid("user_id").notNull(),
    invitedBy: uuid("invited_by"),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id"),
  },
  (table) => [
    index("idx_shelter_assignments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_shelter_assignments_shelter").using("btree", table.shelterId.asc().nullsLast().op("uuid_ops")),
    index("idx_shelter_assignments_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shelter_assignments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.shelterId],
      foreignColumns: [shelters.orgId, shelters.id],
      name: "shelter_assignments_shelter_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId, table.shelterId],
      foreignColumns: [shelters.orgId, shelters.eventId, shelters.id],
      name: "shelter_assignments_shelter_same_event_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.userId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "shelter_assignments_user_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId, table.userId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "shelter_assignments_participant_same_event_fkey",
    }).onDelete("cascade"),
    uniqueIndex("shelter_assignments_legacy_shelter_user_key")
      .on(table.shelterId, table.userId)
      .where(sql`${table.eventId} IS NULL`),
    uniqueIndex("shelter_assignments_event_shelter_user_key")
      .on(table.orgId, table.eventId, table.shelterId, table.userId)
      .where(sql`${table.eventId} IS NOT NULL`),
    pgPolicy("shelter_assignments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "shelter_assignments_status_check",
      sql`status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'invited'::text, 'declined'::text])`,
    ),
  ],
);

/** Server-only pre-shelter requests; no browser grants or RLS policies. */
export const shelterPayerRequests = pgTable(
  "shelter_payer_requests",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    requesterId: uuid("requester_id").notNull(),
    payerId: uuid("payer_id").notNull(),
    year: integer(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    eventId: uuid("event_id"),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shelter_payer_requests_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.requesterId],
      foreignColumns: [profiles.id],
      name: "shelter_payer_requests_requester_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.payerId],
      foreignColumns: [profiles.id],
      name: "shelter_payer_requests_payer_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "shelter_payer_requests_event_same_org_fkey",
    }),
    uniqueIndex("shelter_payer_requests_legacy_members_year_key")
      .on(table.orgId, table.requesterId, table.payerId, table.year)
      .where(sql`${table.eventId} IS NULL`),
    uniqueIndex("shelter_payer_requests_event_members_key")
      .on(table.orgId, table.eventId, table.requesterId, table.payerId)
      .where(sql`${table.eventId} IS NOT NULL`),
    check("shelter_payer_requests_distinct_members", sql`${table.requesterId} <> ${table.payerId}`),
    check("shelter_payer_requests_legacy_year_required", sql`event_id IS NOT NULL OR year IS NOT NULL`),
    index("idx_shelter_payer_requests_payer").on(table.orgId, table.payerId, table.year),
  ],
).enableRLS();
