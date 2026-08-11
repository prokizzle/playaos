import { sql } from "drizzle-orm";
import {
  check,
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

import { globalAccounts } from "./listings";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Packing domain tables — prefer `@playa-os/db/schema/packing`.
 * See ADR-064.
 */

export const packingListCategories = pgTable(
  "packing_list_categories",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    sortOrder: integer("sort_order").default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_packing_list_categories_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "packing_list_categories_org_id_organizations_id_fk",
    }),
    pgPolicy("packing_list_categories_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const packingListItems = pgTable(
  "packing_list_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    categoryId: uuid("category_id").notNull(),
    name: text().notNull(),
    notes: text(),
    sortOrder: integer("sort_order").default(0),
    /** When set, this row patches the base template item with this slug rather than adding a new item. */
    overridesSlug: text("overrides_slug"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_packing_list_items_category").using("btree", table.categoryId.asc().nullsLast().op("uuid_ops")),
    index("idx_packing_list_items_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_packing_list_items_overrides").on(table.overridesSlug),
    foreignKey({
      columns: [table.categoryId],
      foreignColumns: [packingListCategories.id],
      name: "packing_list_items_category_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "packing_list_items_org_id_organizations_id_fk",
    }),
    pgPolicy("packing_list_items_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const memberPackingItems = pgTable(
  "member_packing_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    itemId: uuid("item_id").notNull(),
    status: text().default("need").notNull(),
    memberNotes: text("member_notes"),
    year: integer().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_member_packing_items_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_packing_items_user_year").using(
      "btree",
      table.userId.asc().nullsLast(),
      table.year.asc().nullsLast(),
    ),
    foreignKey({
      columns: [table.itemId],
      foreignColumns: [packingListItems.id],
      name: "member_packing_items_item_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_packing_items_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "member_packing_items_user_id_fkey",
    }).onDelete("cascade"),
    unique("member_packing_items_user_id_item_id_year_key").on(table.userId, table.itemId, table.year),
    pgPolicy("member_packing_items_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "member_packing_items_status_check",
      sql`status = ANY (ARRAY['have'::text, 'need'::text, 'nope'::text, 'packed'::text, 'camp_has'::text])`,
    ),
  ],
);

export const memberCustomPackingItems = pgTable(
  "member_custom_packing_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    categoryId: uuid("category_id").notNull(),
    name: text().notNull(),
    status: text().default("need").notNull(),
    notes: text(),
    year: integer().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_member_custom_packing_items_category").using("btree", table.categoryId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_custom_packing_items_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_custom_packing_items_user_year").using(
      "btree",
      table.userId.asc().nullsLast(),
      table.year.asc().nullsLast(),
    ),
    foreignKey({
      columns: [table.categoryId],
      foreignColumns: [packingListCategories.id],
      name: "member_custom_packing_items_category_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_custom_packing_items_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "member_custom_packing_items_user_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("member_custom_packing_items_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "member_custom_packing_items_status_check",
      sql`status = ANY (ARRAY['have'::text, 'need'::text, 'nope'::text, 'packed'::text, 'camp_has'::text])`,
    ),
  ],
);

export const packingCatalogItems = pgTable(
  "packing_catalog_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    submitterId: uuid("submitter_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    name: text().notNull(),
    category: text().notNull(),
    tags: text().array().notNull().default(sql`ARRAY[]::text[]`),
    description: text(),
    defaultQty: integer("default_qty").default(1).notNull(),
    unit: text(),
    voteScore: integer("vote_score").default(0).notNull(),
    status: text().default("active").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_packing_catalog_category").on(table.category),
    index("idx_packing_catalog_score").on(table.voteScore.desc()),
    pgPolicy("packing_catalog_select", { as: "permissive", for: "select", using: sql`status = 'active'` }),
    pgPolicy("packing_catalog_insert_own", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`submitter_id = current_supabase_user_id()`,
    }),
    check("packing_catalog_status_check", sql`status = ANY (ARRAY['active','removed']::text[])`),
  ],
);

export const packingCatalogVotes = pgTable(
  "packing_catalog_votes",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => packingCatalogItems.id, { onDelete: "cascade" }),
    supabaseUserId: uuid("supabase_user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    value: integer().notNull(), // +1 or -1
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("packing_catalog_votes_item_user_key").on(table.catalogItemId, table.supabaseUserId),
    pgPolicy("packing_catalog_votes_insert_own", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`supabase_user_id = current_supabase_user_id()`,
    }),
    pgPolicy("packing_catalog_votes_update_own", {
      as: "permissive",
      for: "update",
      to: ["authenticated"],
      using: sql`supabase_user_id = current_supabase_user_id()`,
      withCheck: sql`supabase_user_id = current_supabase_user_id()`,
    }),
    check("packing_catalog_votes_value_check", sql`value = 1 OR value = -1`),
  ],
);

export const personalItems = pgTable(
  "personal_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    supabaseUserId: uuid("supabase_user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    catalogItemId: uuid("catalog_item_id").references(() => packingCatalogItems.id, { onDelete: "set null" }),
    name: text().notNull(),
    category: text().notNull(),
    tags: text().array().notNull().default(sql`ARRAY[]::text[]`),
    qty: integer().default(1).notNull(),
    unit: text(),
    containerId: uuid("container_id").references(() => containers.id, { onDelete: "set null" }),
    notes: text(),
    /** When set, this row patches the base template item with this slug rather than adding a new item. */
    overridesSlug: text("overrides_slug"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_personal_items_user").on(table.supabaseUserId),
    index("idx_personal_items_container").on(table.containerId),
    index("idx_personal_items_overrides").on(table.overridesSlug),
    pgPolicy("personal_items_select_own", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`supabase_user_id = current_supabase_user_id()`,
    }),
    pgPolicy("personal_items_insert_own", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`supabase_user_id = current_supabase_user_id()`,
    }),
    pgPolicy("personal_items_update_own", {
      as: "permissive",
      for: "update",
      to: ["authenticated"],
      using: sql`supabase_user_id = current_supabase_user_id()`,
      withCheck: sql`supabase_user_id = current_supabase_user_id()`,
    }),
    pgPolicy("personal_items_delete_own", {
      as: "permissive",
      for: "delete",
      to: ["authenticated"],
      using: sql`supabase_user_id = current_supabase_user_id()`,
    }),
  ],
);

export const containers = pgTable(
  "containers",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    supabaseUserId: uuid("supabase_user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    name: text().notNull(),
    type: text().default("other").notNull(), // hdx_tote, suitcase, box, bag, other
    size: text(),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_containers_user").on(table.supabaseUserId),
    pgPolicy("containers_select_own", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`supabase_user_id = current_supabase_user_id()`,
    }),
    pgPolicy("containers_insert_own", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`supabase_user_id = current_supabase_user_id()`,
    }),
    pgPolicy("containers_update_own", {
      as: "permissive",
      for: "update",
      to: ["authenticated"],
      using: sql`supabase_user_id = current_supabase_user_id()`,
      withCheck: sql`supabase_user_id = current_supabase_user_id()`,
    }),
    pgPolicy("containers_delete_own", {
      as: "permissive",
      for: "delete",
      to: ["authenticated"],
      using: sql`supabase_user_id = current_supabase_user_id()`,
    }),
    check("containers_type_check", sql`type = ANY (ARRAY['hdx_tote','suitcase','box','bag','other']::text[])`),
  ],
);
