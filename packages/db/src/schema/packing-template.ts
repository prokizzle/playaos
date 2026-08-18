import { sql } from "drizzle-orm";
import { check, index, integer, pgPolicy, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

import { globalAccounts } from "./listings";
import { organizations } from "./organizations";
import { containers } from "./packing";

/**
 * The curated global packing base (see the 2026-08-08 composition spec).
 *
 * Deliberately has no `org_id`: this is the layer every camp and person composes
 * against, and a per-org column would reintroduce the frozen copy it replaces.
 */
export const SHELTER_TYPES = ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"] as const;

export type ShelterType = (typeof SHELTER_TYPES)[number];

/** Matches the packing_item_status_status_check constraint below. */
export const PACKING_ITEM_STATUSES = ["have", "need", "nope", "packed", "camp_has"] as const;

/** Status buttons + hide exposed on MCP packing item cards. */
export const PACKING_ITEM_CARD_ACTIONS = ["have", "need", "nope", "packed", "camp_has", "hide"] as const;

export type PackingItemStatusValue = (typeof PACKING_ITEM_STATUSES)[number];

export const PACKING_TEMPLATE_SOURCES = ["curated", "community"] as const;

export type PackingTemplateSource = (typeof PACKING_TEMPLATE_SOURCES)[number];

/** Sources a caller can opt into beyond the always-included curated base. */
export const JOINABLE_PACKING_SOURCES = ["community"] as const;

export type JoinablePackingSource = (typeof JOINABLE_PACKING_SOURCES)[number];

export const packingTemplateItems = pgTable(
  "packing_template_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    /**
     * Stable natural key, e.g. "shelter/rebar-caps". Hides, overrides, and status
     * all reference this rather than `id`, because the generator rewrites `id` on
     * every regeneration and would orphan them.
     */
    slug: text().notNull(),
    category: text().notNull(),
    name: text().notNull(),
    notes: text(),
    /** Empty array means universal. A non-empty array restricts the item to those shelters. */
    shelters: text().array().notNull().default(sql`ARRAY[]::text[]`),
    qty: integer(),
    unit: text(),
    /** Cited where the claim is a quantity, a spec, or contested. Null for the self-evident. */
    source: text(),
    /** States a disagreement between sources instead of resolving it. */
    contested: text(),
    sortOrder: integer("sort_order").default(0).notNull(),
    /** 'curated' (default, always shown) or 'community' (opt-in per user via a join row). */
    sourceList: text("source_list").notNull().default("curated"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("packing_template_items_slug_key").on(table.slug),
    index("idx_packing_template_category").on(table.category),
    pgPolicy("packing_template_items_select_all", {
      as: "permissive",
      for: "select",
      using: sql`true`,
    }),
    check("packing_template_items_source_list_check", sql`source_list = ANY (ARRAY['curated','community']::text[])`),
  ],
);

/**
 * Two hide tables rather than one with a nullable owner: each policy is then a
 * plain equality check. A branching policy is the shape that produced the
 * deny-all incidents behind ADR-061.
 */
export const packingTemplateHidesOrg = pgTable(
  "packing_template_hides_org",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    slug: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("packing_template_hides_org_key").on(table.orgId, table.slug),
    pgPolicy("packing_template_hides_org_select", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
      withCheck: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const packingTemplateHidesUser = pgTable(
  "packing_template_hides_user",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    supabaseUserId: uuid("supabase_user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    slug: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("packing_template_hides_user_key").on(table.supabaseUserId, table.slug),
    pgPolicy("packing_template_hides_user_select", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(supabase_user_id = current_supabase_user_id())`,
      withCheck: sql`(supabase_user_id = current_supabase_user_id())`,
    }),
  ],
);

/**
 * Presence of a row means the user has opted into that source. 'curated' is never a row here
 * — it's always included, so there's nothing to record. Same shape as
 * packingTemplateHidesUser: one FOR ALL policy keyed on supabase_user_id.
 */
export const packingTemplateSourceJoinsUser = pgTable(
  "packing_template_source_joins_user",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    supabaseUserId: uuid("supabase_user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    sourceList: text("source_list").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("packing_template_source_joins_user_key").on(table.supabaseUserId, table.sourceList),
    pgPolicy("packing_template_source_joins_user_write_own", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(supabase_user_id = current_supabase_user_id())`,
      withCheck: sql`(supabase_user_id = current_supabase_user_id())`,
    }),
    check("packing_template_source_joins_user_source_list_check", sql`source_list = ANY (ARRAY['community']::text[])`),
  ],
);

/**
 * The single status store. Keyed by slug so it works identically for a base item,
 * a camp add, and a personal add — camp and personal adds get synthetic slugs
 * ("camp:<uuid>" / "me:<uuid>").
 *
 * Year lives here and not on `personal_items` on purpose: a personal item is a
 * thing you own across years; only its status is per-year.
 */
export const packingItemStatus = pgTable(
  "packing_item_status",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    supabaseUserId: uuid("supabase_user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    slug: text().notNull(),
    year: integer().notNull(),
    status: text().default("need").notNull(),
    /** Per-user annotation. Distinct from item `notes` composed across layers (ADR-080). */
    memberNotes: text("member_notes"),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("packing_item_status_user_slug_year_key").on(table.supabaseUserId, table.slug, table.year),
    index("idx_packing_item_status_user_year").on(table.supabaseUserId, table.year),
    pgPolicy("packing_item_status_write_own", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(supabase_user_id = current_supabase_user_id())`,
      withCheck: sql`(supabase_user_id = current_supabase_user_id())`,
    }),
    check(
      "packing_item_status_status_check",
      sql`status = ANY (ARRAY['have','need','nope','packed','camp_has']::text[])`,
    ),
  ],
);

/**
 * Where an item physically sits for a BM year. Keyed by slug (same identity as
 * packing_item_status) so template, camp, and personal items can all go in a bag.
 * App helpers couple place → status `packed` and unpack → `have` (ADR-074).
 */
export const packingItemPlacements = pgTable(
  "packing_item_placements",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    supabaseUserId: uuid("supabase_user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    slug: text().notNull(),
    year: integer().notNull(),
    containerId: uuid("container_id")
      .notNull()
      .references(() => containers.id, { onDelete: "cascade" }),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("packing_item_placements_user_slug_year_key").on(table.supabaseUserId, table.slug, table.year),
    index("idx_packing_item_placements_user_year").on(table.supabaseUserId, table.year),
    index("idx_packing_item_placements_container").on(table.containerId),
    pgPolicy("packing_item_placements_write_own", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(supabase_user_id = current_supabase_user_id()) AND EXISTS (
        SELECT 1 FROM public.containers c
        WHERE c.id = container_id AND c.supabase_user_id = current_supabase_user_id()
      )`,
      withCheck: sql`(supabase_user_id = current_supabase_user_id()) AND EXISTS (
        SELECT 1 FROM public.containers c
        WHERE c.id = container_id AND c.supabase_user_id = current_supabase_user_id()
      )`,
    }),
  ],
);
