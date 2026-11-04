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
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { events } from "./events";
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
    year: integer(),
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
    eventId: uuid("event_id"),
  },
  (table) => [
    index("idx_menu_items_created_by").using("btree", table.createdBy.asc().nullsLast().op("uuid_ops")),
    index("idx_menu_items_meal").using("btree", table.mealType.asc().nullsLast().op("text_ops")),
    index("idx_menu_items_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("menu_items_org_event_date_idx").on(table.orgId, table.eventId, table.date),
    index("idx_menu_items_year_date").using("btree", table.year.asc().nullsLast(), table.date.asc().nullsLast()),
    check("menu_items_legacy_year_required", sql`event_id IS NOT NULL OR year IS NOT NULL`),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "menu_items_event_same_org_fkey",
    }),
    unique("menu_items_org_id_id_key").on(table.orgId, table.id),
    unique("menu_items_org_event_id_key").on(table.orgId, table.eventId, table.id),
    foreignKey({
      columns: [table.orgId, table.createdBy],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "menu_items_created_by_same_org_fkey",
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
    eventId: uuid("event_id"),
  },
  (table) => [
    index("idx_menu_ingredients_item").using("btree", table.menuItemId.asc().nullsLast().op("uuid_ops")),
    index("idx_menu_ingredients_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "menu_ingredients_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.menuItemId],
      foreignColumns: [menuItems.orgId, menuItems.id],
      name: "menu_ingredients_menu_item_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId, table.menuItemId],
      foreignColumns: [menuItems.orgId, menuItems.eventId, menuItems.id],
      name: "menu_ingredients_menu_item_same_event_fkey",
    })
      .onUpdate("cascade")
      .onDelete("cascade"),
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
    year: integer(),
    eventId: uuid("event_id"),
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
    index("kitchen_daily_notes_org_event_idx").on(table.orgId, table.eventId, table.date),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "kitchen_daily_notes_event_same_org_fkey",
    }),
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
    uniqueIndex("kitchen_daily_notes_legacy_org_year_date_key")
      .on(table.orgId, table.year, table.date)
      .where(sql`event_id IS NULL`),
    uniqueIndex("kitchen_daily_notes_event_date_key")
      .on(table.orgId, table.eventId, table.date)
      .where(sql`event_id IS NOT NULL`),
    check("kitchen_daily_notes_legacy_year_required", sql`event_id IS NOT NULL OR year IS NOT NULL`),
    pgPolicy("kitchen_daily_notes_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

/**
 * Per-camp kitchen briefing opt-in + daily send ledger (PLA-1215).
 * Hand-maintained with the kitchen domain module (ADR-064).
 */
export const kitchenBriefingSettings = pgTable(
  "kitchen_briefing_settings",
  {
    orgId: uuid("org_id").primaryKey().notNull(),
    enabled: boolean().default(false).notNull(),
    recipientEmail: text("recipient_email"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "kitchen_briefing_settings_org_id_fkey",
    }).onDelete("cascade"),
    check(
      "kitchen_briefing_settings_recipient_email_check",
      sql`recipient_email IS NULL OR length(TRIM(BOTH FROM recipient_email)) > 0`,
    ),
    pgPolicy("kitchen_briefing_settings_select_admin", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id() AND current_is_org_admin(org_id))`,
    }),
    pgPolicy("kitchen_briefing_settings_insert_super_admin", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = kitchen_briefing_settings.org_id) AND (p.role = 'super_admin'::text)))))`,
    }),
    pgPolicy("kitchen_briefing_settings_update_super_admin", {
      as: "permissive",
      for: "update",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = kitchen_briefing_settings.org_id) AND (p.role = 'super_admin'::text)))))`,
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = kitchen_briefing_settings.org_id) AND (p.role = 'super_admin'::text)))))`,
    }),
  ],
).enableRLS();

export const kitchenBriefingSends = pgTable(
  "kitchen_briefing_sends",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    briefingDate: date("briefing_date").notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    /** NULL only on legacy rows claimed before event scope (playa-0i3qp.11.4.4). */
    eventId: uuid("event_id"),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "kitchen_briefing_sends_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "kitchen_briefing_sends_event_same_org_fkey",
    }).onDelete("cascade"),
    uniqueIndex("kitchen_briefing_sends_legacy_org_date_key")
      .on(table.orgId, table.briefingDate)
      .where(sql`event_id IS NULL`),
    uniqueIndex("kitchen_briefing_sends_event_date_key")
      .on(table.orgId, table.eventId, table.briefingDate)
      .where(sql`event_id IS NOT NULL`),
    pgPolicy("kitchen_briefing_sends_select_admin", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id()) AND current_is_org_admin(org_id)`,
    }),
  ],
).enableRLS();
