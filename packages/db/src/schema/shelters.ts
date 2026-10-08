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
  uuid,
} from "drizzle-orm/pg-core";

import { campYears } from "./camp-years";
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
    year: integer().notNull(),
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
  },
  (table) => [
    index("idx_shelters_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_shelters_owner").using("btree", table.ownerUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_shelters_rv_dues_payer")
      .using("btree", table.rvDuesPayerUserId.asc().nullsLast().op("uuid_ops"))
      .where(sql`(rv_dues_payer_user_id IS NOT NULL)`),
    index("idx_shelters_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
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
    pgPolicy("shelters_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("shelters_rv_amperage_check", sql`rv_amperage = ANY (ARRAY[30, 50])`),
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
      columns: [table.shelterId],
      foreignColumns: [shelters.id],
      name: "shelter_assignments_shelter_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "shelter_assignments_user_id_fkey",
    }).onDelete("cascade"),
    unique("shelter_assignments_shelter_id_user_id_key").on(table.shelterId, table.userId),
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
    year: integer().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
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
      columns: [table.year, table.orgId],
      foreignColumns: [campYears.year, campYears.orgId],
      name: "shelter_payer_requests_camp_year_fk",
    }).onDelete("cascade"),
    unique("shelter_payer_requests_members_year_key").on(table.orgId, table.requesterId, table.payerId, table.year),
    check("shelter_payer_requests_distinct_members", sql`${table.requesterId} <> ${table.payerId}`),
    index("idx_shelter_payer_requests_payer").on(table.orgId, table.payerId, table.year),
  ],
).enableRLS();
