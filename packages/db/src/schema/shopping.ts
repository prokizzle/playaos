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
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    orgId: uuid("org_id").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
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
    foreignKey({
      columns: [table.assigneeId],
      foreignColumns: [profiles.id],
      name: "shopping_items_assignee_id_fkey",
    }),
    foreignKey({
      columns: [table.inventoryItemId],
      foreignColumns: [inventoryItems.id],
      name: "shopping_items_inventory_item_id_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shopping_items_org_id_organizations_id_fk",
    }),
    check("shopping_items_status_check", sql`status = ANY (ARRAY['open'::text, 'completed'::text, 'cancelled'::text])`),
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
