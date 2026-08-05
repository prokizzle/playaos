import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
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

import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Kitchen domain tables — prefer `@playa-os/db/schema/kitchen`.
 * See ADR-064.
 */

export const menuItems = pgTable(
  "menu_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    year: integer().default(sql`EXTRACT(year FROM now())`).notNull(),
    date: date().notNull(),
    mealType: text("meal_type").notNull(),
    name: text().notNull(),
    description: text(),
    isVegan: boolean("is_vegan").default(false),
    isVegetarian: boolean("is_vegetarian").default(false),
    isGlutenFree: boolean("is_gluten_free").default(false),
    createdBy: uuid("created_by"),
    isActive: boolean("is_active").default(true),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    perCapitaQuantity: numeric("per_capita_quantity", { precision: 8, scale: 3 }),
    stationAssignment: text("station_assignment"),
    leadAssignment: text("lead_assignment"),
    prepNotes: text("prep_notes"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_menu_items_created_by").using("btree", table.createdBy.asc().nullsLast().op("uuid_ops")),
    index("idx_menu_items_meal").using("btree", table.mealType.asc().nullsLast().op("text_ops")),
    index("idx_menu_items_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_menu_items_year_date").using("btree", table.year.asc().nullsLast(), table.date.asc().nullsLast()),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [profiles.id],
      name: "menu_items_created_by_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "menu_items_org_id_organizations_id_fk",
    }),
    pgPolicy("menu_items_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "menu_items_meal_type_check",
      sql`meal_type = ANY (ARRAY['breakfast'::text, 'lunch'::text, 'dinner'::text, 'snack'::text])`,
    ),
  ],
);

export const menuIngredients = pgTable(
  "menu_ingredients",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    menuItemId: uuid("menu_item_id").notNull(),
    ingredient: text().notNull(),
    quantityPerPerson: numeric("quantity_per_person", { precision: 10, scale: 2 }),
    unit: text(),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_menu_ingredients_item").using("btree", table.menuItemId.asc().nullsLast().op("uuid_ops")),
    index("idx_menu_ingredients_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.menuItemId],
      foreignColumns: [menuItems.id],
      name: "menu_ingredients_menu_item_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "menu_ingredients_org_id_organizations_id_fk",
    }),
    pgPolicy("menu_ingredients_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const kitchenDailyNotes = pgTable(
  "kitchen_daily_notes",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    year: integer().default(sql`EXTRACT(year FROM now())`).notNull(),
    date: date().notNull(),
    headcountEstimate: integer("headcount_estimate"),
    veganCount: integer("vegan_count"),
    vegetarianCount: integer("vegetarian_count"),
    glutenFreeCount: integer("gluten_free_count"),
    notes: text(),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_kitchen_daily_notes_created_by").using("btree", table.createdBy.asc().nullsLast().op("uuid_ops")),
    index("idx_kitchen_daily_notes_date").using("btree", table.year.asc().nullsLast(), table.date.asc().nullsLast()),
    index("idx_kitchen_daily_notes_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [profiles.id],
      name: "kitchen_daily_notes_created_by_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "kitchen_daily_notes_org_id_organizations_id_fk",
    }),
    unique("kitchen_daily_notes_org_id_year_date_key").on(table.orgId, table.year, table.date),
    pgPolicy("kitchen_daily_notes_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);
