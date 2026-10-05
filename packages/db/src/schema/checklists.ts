import { sql } from "drizzle-orm";
import {
  boolean,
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

import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Checklists domain tables — prefer `@playa-os/db/schema/checklists`.
 * See ADR-064.
 */

export const checklistCategories = pgTable(
  "checklist_categories",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    sortOrder: integer("sort_order").default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_checklist_categories_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "checklist_categories_org_id_organizations_id_fk",
    }),
    pgPolicy("checklist_categories_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const checklistItems = pgTable(
  "checklist_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    categoryId: uuid("category_id").notNull(),
    name: text().notNull(),
    notes: text(),
    // must | nice | optional | na (PLA-1340). NULL is treated as 'nice' by the UI.
    priority: text(),
    firstTimerOnly: boolean("first_timer_only").default(false),
    sortOrder: integer("sort_order").default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_checklist_items_category").using("btree", table.categoryId.asc().nullsLast().op("uuid_ops")),
    index("idx_checklist_items_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.categoryId],
      foreignColumns: [checklistCategories.id],
      name: "checklist_items_category_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "checklist_items_org_id_organizations_id_fk",
    }),
    pgPolicy("checklist_items_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const memberChecklistProgress = pgTable(
  "member_checklist_progress",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    itemId: uuid("item_id").notNull(),
    completed: boolean().default(false),
    year: integer().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_member_checklist_progress_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_checklist_progress_user_year").using(
      "btree",
      // No opclasses: prod is `btree (user_id, year)` with defaults, matching
      // payments.ts and the sibling idx_member_custom_checklist_items_user_year
      // below. Declaring one column's default explicitly and not the other is
      // drizzle-kit pull noise and invites spurious diffs.
      table.userId.asc().nullsLast(),
      table.year.asc().nullsLast(),
    ),
    foreignKey({
      columns: [table.itemId],
      foreignColumns: [checklistItems.id],
      name: "member_checklist_progress_item_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_checklist_progress_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "member_checklist_progress_user_id_fkey",
    }).onDelete("cascade"),
    unique("member_checklist_progress_user_id_item_id_year_key").on(table.userId, table.itemId, table.year),
    pgPolicy("member_checklist_progress_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const memberCustomChecklistItems = pgTable(
  "member_custom_checklist_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    categoryId: uuid("category_id").notNull(),
    name: text().notNull(),
    completed: boolean().default(false),
    year: integer().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_member_custom_checklist_items_category").using(
      "btree",
      table.categoryId.asc().nullsLast().op("uuid_ops"),
    ),
    index("idx_member_custom_checklist_items_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_custom_checklist_items_user_year").using(
      "btree",
      table.userId.asc().nullsLast(),
      table.year.asc().nullsLast(),
    ),
    foreignKey({
      columns: [table.categoryId],
      foreignColumns: [checklistCategories.id],
      name: "member_custom_checklist_items_category_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_custom_checklist_items_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "member_custom_checklist_items_user_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("member_custom_checklist_items_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);
