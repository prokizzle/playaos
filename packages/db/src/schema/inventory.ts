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

import { inventoryCategory, inventoryCondition, inventoryUsageCategory } from "./enums";
import { campServices } from "./org-content";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Inventory domain tables — prefer `@playa-os/db/schema/inventory`.
 * See ADR-064.
 */

export const inventoryLocations = pgTable(
  "inventory_locations",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    name: text().notNull(),
    slug: text().notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_inventory_locations_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "inventory_locations_org_id_fkey",
    }).onDelete("cascade"),
    unique("inventory_locations_org_id_id_key").on(table.orgId, table.id),
    unique("inventory_locations_org_id_slug_key").on(table.orgId, table.slug),
    pgPolicy("inventory_locations_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const inventoryItems = pgTable(
  "inventory_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    description: text(),
    category: inventoryCategory().default("other").notNull(),
    quantityOnHand: integer("quantity_on_hand").default(0).notNull(),
    quantityNeeded: integer("quantity_needed").default(0),
    unitCost: numeric("unit_cost", { precision: 10, scale: 2 }),
    purchaseUrl: text("purchase_url"),
    notes: text(),
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    conditionStatus: inventoryCondition("condition_status").default("functional"),
    packingPriority: integer("packing_priority").default(50),
    loadLast: boolean("load_last").default(false),
    usageCategory: inventoryUsageCategory("usage_category").default("general"),
    auditedBy: uuid("audited_by"),
    orgId: uuid("org_id").notNull(),
    locationId: uuid("location_id").notNull(),
    serviceId: uuid("service_id"),
  },
  (table) => [
    index("idx_inventory_condition").using("btree", table.conditionStatus.asc().nullsLast().op("enum_ops")),
    index("idx_inventory_items_audited_by").using("btree", table.auditedBy.asc().nullsLast().op("uuid_ops")),
    index("idx_inventory_items_category").using("btree", table.category.asc().nullsLast().op("enum_ops")),
    index("idx_inventory_items_location_id").using("btree", table.locationId.asc().nullsLast().op("uuid_ops")),
    index("idx_inventory_items_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_inventory_items_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    index("idx_inventory_load_order").using(
      "btree",
      table.locationId.asc().nullsLast(),
      table.packingPriority.asc().nullsLast(),
    ),
    unique("inventory_items_org_id_id_key").on(table.orgId, table.id),
    foreignKey({
      columns: [table.auditedBy],
      foreignColumns: [profiles.id],
      name: "inventory_items_audited_by_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "inventory_items_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.locationId],
      foreignColumns: [inventoryLocations.orgId, inventoryLocations.id],
      name: "inventory_items_org_location_id_fkey",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.orgId, table.serviceId],
      foreignColumns: [campServices.orgId, campServices.id],
      name: "inventory_items_org_id_service_id_fkey",
      // SQL: ON DELETE SET NULL (service_id) — Drizzle cannot name the column list.
    }).onDelete("set null"),
    pgPolicy("inventory_items_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const inventoryTransactions = pgTable(
  "inventory_transactions",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    itemId: uuid("item_id").notNull(),
    transactionType: text("transaction_type").notNull(),
    quantity: integer().notNull(),
    previousQuantity: integer("previous_quantity").notNull(),
    newQuantity: integer("new_quantity").notNull(),
    performedBy: uuid("performed_by"),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_inventory_transactions_item").using("btree", table.itemId.asc().nullsLast().op("uuid_ops")),
    index("idx_inventory_transactions_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_inventory_transactions_performed_by").using("btree", table.performedBy.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.itemId],
      foreignColumns: [inventoryItems.id],
      name: "inventory_transactions_item_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "inventory_transactions_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.performedBy],
      foreignColumns: [profiles.id],
      name: "inventory_transactions_performed_by_fkey",
    }),
    pgPolicy("inventory_transactions_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "inventory_transactions_transaction_type_check",
      sql`transaction_type = ANY (ARRAY['check_out'::text, 'check_in'::text, 'adjustment'::text, 'loss'::text, 'purchase'::text])`,
    ),
  ],
);

export const inventoryAuditLogs = pgTable(
  "inventory_audit_logs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    itemId: uuid("item_id").notNull(),
    quantityOnHand: integer("quantity_on_hand").notNull(),
    quantityDamaged: integer("quantity_damaged").default(0).notNull(),
    quantityMissing: integer("quantity_missing").default(0).notNull(),
    notes: text(),
    auditedBy: uuid("audited_by"),
    auditedAt: timestamp("audited_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_audit_logs_audited_at").using("btree", table.auditedAt.desc().nullsFirst().op("timestamptz_ops")),
    index("idx_audit_logs_item").using("btree", table.itemId.asc().nullsLast().op("uuid_ops")),
    index("idx_audit_logs_item_audited").using(
      "btree",
      // No opclasses: the pull transposed them (timestamptz_ops landed on the
      // uuid column and uuid_ops on the timestamptz one, neither of which is
      // valid for its type). The correct classes are both the type defaults, so
      // omitting them matches prod and the payments.ts convention.
      table.itemId.asc().nullsLast(),
      table.auditedAt.desc().nullsFirst(),
    ),
    index("idx_inventory_audit_logs_audited_by").using("btree", table.auditedBy.asc().nullsLast().op("uuid_ops")),
    index("idx_inventory_audit_logs_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.auditedBy],
      foreignColumns: [profiles.id],
      name: "inventory_audit_logs_audited_by_fkey",
    }),
    foreignKey({
      columns: [table.itemId],
      foreignColumns: [inventoryItems.id],
      name: "inventory_audit_logs_item_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "inventory_audit_logs_org_id_organizations_id_fk",
    }),
    pgPolicy("inventory_audit_logs_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);
