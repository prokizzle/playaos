import { sql } from "drizzle-orm";
import {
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
  uuid,
} from "drizzle-orm/pg-core";

import { taskTeam } from "./enums";
import { eventParticipations } from "./event-participation";
import { events } from "./events";
import { inventoryItems } from "./inventory";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Shopping list domain (PLA-86, part 2 — procurement tracking).
 * See ADR-064.
 */

export const shoppingItems = pgTable(
  "shopping_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    title: text().notNull(),
    quantity: integer(),
    unitCost: numeric("unit_cost", { precision: 10, scale: 2 }),
    store: text(),
    notes: text(),
    status: text().default("open").notNull(),
    assigneeId: uuid("assignee_id"),
    team: taskTeam(),
    dueDate: date("due_date"),
    inventoryItemId: uuid("inventory_item_id"),
    year: integer(),
    orgId: uuid("org_id").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    eventId: uuid("event_id"),
  },
  (table) => [
    index("idx_shopping_items_year_status").using(
      "btree",
      table.year.asc().nullsLast(),
      table.status.asc().nullsLast(),
    ),
    index("idx_shopping_items_inventory_item")
      .using("btree", table.inventoryItemId.asc().nullsLast().op("uuid_ops"))
      .where(sql`(inventory_item_id IS NOT NULL)`),
    index("idx_shopping_items_org_year").using("btree", table.orgId.asc().nullsLast(), table.year.asc().nullsLast()),
    index("shopping_items_org_event_status_idx").on(table.orgId, table.eventId, table.status),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "shopping_items_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.assigneeId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "shopping_items_assignee_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.assigneeId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "shopping_items_assignee_participant_same_event_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.inventoryItemId],
      foreignColumns: [inventoryItems.orgId, inventoryItems.id],
      name: "shopping_items_inventory_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shopping_items_org_id_organizations_id_fk",
    }),
    check("shopping_items_status_check", sql`status = ANY (ARRAY['open'::text, 'completed'::text, 'cancelled'::text])`),
    check("shopping_items_legacy_year_required", sql`event_id IS NOT NULL OR year IS NOT NULL`),
    pgPolicy("shopping_items_write_admin", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = shopping_items.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = shopping_items.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
    }),
  ],
);
