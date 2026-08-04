import { sql } from "drizzle-orm";
import {
  date,
  foreignKey,
  index,
  integer,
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
 * SAP domain tables — prefer `@playa-os/db/schema/sap`.
 * See ADR-064.
 */

export const sapAllocations = pgTable(
  "sap_allocations",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    totalAllocated: integer("total_allocated").default(0).notNull(),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_sap_allocations_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "sap_allocations_org_id_organizations_id_fk",
    }),
    unique("sap_allocations_year_key").on(table.year),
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
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    vehicleDescription: text("vehicle_description"),
    licensePlate: text("license_plate"),
    arrivalDate: date("arrival_date"),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    sapNumber: text("sap_number"),
    orgId: uuid("org_id").notNull(),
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
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "sap_assignments_user_id_fkey",
    }).onDelete("cascade"),
    unique("sap_assignments_user_id_year_key").on(table.userId, table.year),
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
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    accessDate: date("access_date").notNull(),
    slotsAvailable: integer("slots_available").default(0).notNull(),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_sap_day_allocations_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_sap_day_allocations_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "sap_day_allocations_org_id_organizations_id_fk",
    }),
    unique("sap_day_allocations_year_access_date_key").on(table.year, table.accessDate),
    pgPolicy("sap_day_allocations_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);
