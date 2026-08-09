import { type SQL, sql } from "drizzle-orm";
import { check, index, integer, pgPolicy, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

import { citext } from "./citext";
import { organizations } from "./organizations";
import { tsvector } from "./tsvector";

/**
 * Listings/gift-layer domain — prefer `@playa-os/db/schema/listings`.
 * See ADR-064.
 */

// PLA-841: platform identity, mirroring auth.users 1:1 (id = auth.users.id).
// The DB enforces `id references auth.users(id) on delete cascade` (see the
// migration); that cross-schema FK is intentionally not modeled here, matching
// how the codebase keeps auth.users out of the Drizzle relation graph. Distinct
// from `profiles` (per-org membership/roles); a gift-layer user has a
// global_accounts row and zero profiles.
export const globalAccounts = pgTable(
  "global_accounts",
  {
    id: uuid().primaryKey().notNull(),
    // Nullable: mirrors auth.users.email, which is null for phone-only /
    // anonymous auth (PLA-842 drops the NOT NULL added in PLA-841).
    email: citext("email"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    status: text().default("active").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    preferredShelter: text("preferred_shelter"),
  },
  (table) => [
    index("idx_global_accounts_email").on(table.email),
    pgPolicy("global_accounts_select_self", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(id = current_supabase_user_id())`,
    }),
    check(
      "global_accounts_status_check",
      sql`status = ANY (ARRAY['active'::text, 'inactive'::text, 'suspended'::text])`,
    ),
    // Matches SHELTER_TYPES (./packing-template.ts) and the migration's
    // global_accounts_preferred_shelter_check. Inlined rather than imported to avoid a
    // circular import — packing-template.ts already imports globalAccounts from this file.
    check(
      "global_accounts_preferred_shelter_check",
      sql`preferred_shelter IS NULL OR preferred_shelter = ANY (ARRAY['rv'::text, 'shiftpod'::text, 'tent'::text, 'hexayurt'::text, 'other'::text, 'car'::text, 'truck'::text, 'van'::text, 'trailer'::text])`,
    ),
  ],
);

// PlayaOS internal staff who moderate the cross-camp public marketplace (PLA-869). Membership (by
// Supabase auth user id) is the platform-staff gate. Server-only: RLS on, no policies — only the
// privileged server client reads it.
export const platformStaff = pgTable("platform_staff", {
  supabaseUserId: uuid("supabase_user_id").primaryKey().notNull(),
  note: text(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}).enableRLS();

// M4 public marketplace (ported from camp-list). Owner = a global_accounts row
// (gift-layer identity). FTS via a generated tsvector column. See ADR-044.
export const listings = pgTable(
  "listings",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    category: text().notNull(),
    subcategory: text(),
    title: text().notNull(),
    body: text().notNull(),
    price: integer(),
    location: text(),
    replyEmail: citext("reply_email").notNull(),
    status: text().default("active").notNull(),
    // Camp-scoped marketplace (PLA-873): "public" listings are world-readable; "camp"
    // listings belong to orgId and are members-only (RLS). Gated by campScopedMarketplace.
    scope: text().default("public").notNull(),
    orgId: uuid("org_id").references(() => organizations.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(body, '')), 'B')`,
    ),
  },
  (table) => [
    index("idx_listings_search").using("gin", table.searchVector),
    index("idx_listings_active_created").on(table.createdAt.desc()).where(sql`status = 'active'`),
    pgPolicy("listings_select_active", {
      as: "permissive",
      for: "select",
      using: sql`status = 'active' AND scope = 'public'`,
    }),
    pgPolicy("listings_select_camp_member", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`scope = 'camp' AND status = 'active' AND org_id = current_org_id()`,
    }),
    pgPolicy("listings_select_own", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`user_id = current_supabase_user_id()`,
    }),
    pgPolicy("listings_insert_own", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`user_id = current_supabase_user_id() AND ((scope = 'public' AND org_id IS NULL) OR (scope = 'camp' AND org_id = current_org_id()))`,
    }),
    pgPolicy("listings_update_own", {
      as: "permissive",
      for: "update",
      to: ["authenticated"],
      using: sql`user_id = current_supabase_user_id()`,
      withCheck: sql`user_id = current_supabase_user_id() AND ((scope = 'public' AND org_id IS NULL) OR (scope = 'camp' AND org_id = current_org_id()))`,
    }),
    pgPolicy("listings_delete_own", {
      as: "permissive",
      for: "delete",
      to: ["authenticated"],
      using: sql`user_id = current_supabase_user_id()`,
    }),
    check("listings_title_check", sql`char_length(title) <= 100`),
    check("listings_body_check", sql`char_length(body) <= 5000`),
    check(
      "listings_category_check",
      sql`category = ANY (ARRAY['for_sale','free','wanted','services','gigs','housing','lost_found','rides','community','missed_connections']::text[])`,
    ),
    check("listings_status_check", sql`status = ANY (ARRAY['active','removed','hidden']::text[])`),
    check("listings_scope_check", sql`scope = ANY (ARRAY['public','camp']::text[])`),
    check(
      "listings_scope_org_check",
      sql`(scope = 'public' AND org_id IS NULL) OR (scope = 'camp' AND org_id IS NOT NULL)`,
    ),
  ],
);

export const listingImages = pgTable(
  "listing_images",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    storagePath: text("storage_path").notNull(),
    position: integer().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_listing_images_listing").on(table.listingId),
    pgPolicy("listing_images_select", {
      as: "permissive",
      for: "select",
      // Images follow their parent's visibility: public images for everyone, camp
      // images only for members of the owning org (self-contained, not relying on
      // listings-RLS inheritance into the subquery).
      using: sql`EXISTS (SELECT 1 FROM public.listings l WHERE l.id = listing_id AND l.status = 'active' AND (l.scope = 'public' OR l.org_id = current_org_id()))`,
    }),
    pgPolicy("listing_images_write_own", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`EXISTS (SELECT 1 FROM public.listings l WHERE l.id = listing_id AND l.user_id = current_supabase_user_id())`,
      withCheck: sql`EXISTS (SELECT 1 FROM public.listings l WHERE l.id = listing_id AND l.user_id = current_supabase_user_id())`,
    }),
    check("listing_images_position_check", sql`position >= 1 AND position <= 6`),
    unique("listing_images_listing_id_position_key").on(table.listingId, table.position),
  ],
);

export const listingFlags = pgTable(
  "listing_flags",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    reason: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("listing_flags_listing_id_user_id_key").on(table.listingId, table.userId),
    pgPolicy("listing_flags_insert_own", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`user_id = current_supabase_user_id()`,
    }),
    pgPolicy("listing_flags_select_own", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`user_id = current_supabase_user_id()`,
    }),
    check("listing_flags_reason_check", sql`reason = ANY (ARRAY['spam','prohibited','other']::text[])`),
  ],
);

export const listingReplies = pgTable(
  "listing_replies",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    fromUserId: uuid("from_user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_listing_replies_listing").on(table.listingId),
    pgPolicy("listing_replies_insert_own", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`from_user_id = current_supabase_user_id()`,
    }),
    pgPolicy("listing_replies_select", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`from_user_id = current_supabase_user_id() OR EXISTS (SELECT 1 FROM public.listings l WHERE l.id = listing_id AND l.user_id = current_supabase_user_id())`,
    }),
  ],
);
