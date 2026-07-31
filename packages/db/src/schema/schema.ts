import { type SQL, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgPolicy,
  pgSchema,
  pgTable,
  pgView,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { citext } from "./citext";
import { tsvector } from "./tsvector";

export const authSchema = pgSchema("auth");

export const authUsers = authSchema.table("users", {
  id: uuid().primaryKey().notNull(),
});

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
  ],
);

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

// PlayaOS internal staff who moderate the cross-camp public marketplace (PLA-869). Membership (by
// Supabase auth user id) is the platform-staff gate. Server-only: RLS on, no policies — only the
// privileged server client reads it.
export const platformStaff = pgTable("platform_staff", {
  supabaseUserId: uuid("supabase_user_id").primaryKey().notNull(),
  note: text(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}).enableRLS();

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

// M6.5 personal API keys — pk_user_* Bearer tokens for CLI/agent access.
// The hashed token is stored; the raw key is shown once on creation.
export const publicApiKeys = pgTable(
  "public_api_keys",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    supabaseUserId: uuid("supabase_user_id")
      .notNull()
      .references(() => globalAccounts.id, { onDelete: "cascade" }),
    label: text().notNull(),
    keyHash: text("key_hash").notNull().unique(),
    keyPrefix: text("key_prefix").notNull(), // "pk_user_" + 8 hex chars for display
    scopes: text().array().notNull().default(sql`ARRAY[]::text[]`),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: "string" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_public_api_keys_user").on(table.supabaseUserId),
    pgPolicy("public_api_keys_select_own", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`supabase_user_id = current_supabase_user_id()`,
    }),
    pgPolicy("public_api_keys_insert_own", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`supabase_user_id = current_supabase_user_id()`,
    }),
    pgPolicy("public_api_keys_update_own", {
      as: "permissive",
      for: "update",
      to: ["authenticated"],
      using: sql`supabase_user_id = current_supabase_user_id()`,
      withCheck: sql`supabase_user_id = current_supabase_user_id()`,
    }),
  ],
);

// M6.6 packing catalog (crowdsourced) + per-user votes (Product Hunt style).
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

// M6.7 personal packing: items + containers, both RLS-scoped to supabase_user_id.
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
    status: text().default("need").notNull(), // "need" | "have"
    containerId: uuid("container_id").references(() => containers.id, { onDelete: "set null" }),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_personal_items_user").on(table.supabaseUserId),
    index("idx_personal_items_container").on(table.containerId),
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
    check("personal_items_status_check", sql`status = ANY (ARRAY['need','have']::text[])`),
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

export const appRole = pgEnum("app_role", ["applicant", "member", "admin", "super_admin"]);
export const bikeOwnership = pgEnum("bike_ownership", ["camp_owned", "member_stored"]);
export const budgetCategory = pgEnum("budget_category", [
  "infrastructure",
  "kitchen",
  "entertainment",
  "sanitation",
  "power",
  "water",
  "supplies",
  "transportation",
  "contingency",
  "other",
]);
export const duesType = pgEnum("dues_type", [
  "base_dues",
  "rv_30amp",
  "rv_50amp",
  "donation",
  "other",
  "standard_dues",
  "supporter_dues",
  "patron_dues",
  "tier_dues",
]);
export const inventoryCategory = pgEnum("inventory_category", [
  "infrastructure",
  "kitchen",
  "power",
  "water",
  "swag",
  "tools",
  "safety",
  "decor",
  "other",
]);
export const inventoryCondition = pgEnum("inventory_condition", ["functional", "needs_repair", "inaccurate", "broken"]);
export const inventoryUsageCategory = pgEnum("inventory_usage_category", [
  "general",
  "external_gifts",
  "medical",
  "restricted",
  "consumable",
]);
export const paymentStatus = pgEnum("payment_status", ["pending", "paid", "overdue", "cancelled"]);
export const scholarshipStatus = pgEnum("scholarship_status", ["assigned", "used", "expired"]);
export const taskPhase = pgEnum("task_phase", ["pre_event", "build_week", "burn_week", "strike"]);
export const taskPriority = pgEnum("task_priority", ["low", "medium", "high", "urgent"]);
export const taskStatus = pgEnum("task_status", ["not_started", "in_progress", "completed", "blocked", "cancelled"]);
export const taskTeam = pgEnum("task_team", [
  "infrastructure",
  "kitchen",
  "power",
  "water",
  "entertainment",
  "logistics",
  "placement",
  "general",
  "lounge",
]);
export const ticketStatus = pgEnum("ticket_status", [
  "have_ticket",
  "need_ticket",
  "step_enrolled",
  "low_income_approved",
]);
export const vehiclePassStatus = pgEnum("vehicle_pass_status", ["need_pass", "have_pass"]);
export const transportMode = pgEnum("transport_mode", [
  "personal_vehicle",
  "rv",
  "burner_bus",
  "rideshare",
  "other",
  "burner_air",
  "private_plane",
]);
export const vendorServiceType = pgEnum("vendor_service_type", [
  "power",
  "water",
  "sanitation",
  "waste",
  "rental",
  "food",
  "supplies",
  "entertainment",
  "other",
]);

export const oauthClients = pgTable(
  "oauth_clients",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    // Nullable for the org-less `mcp_personal` gift-layer client (PLA-961 / ADR-055
    // Slice 1); every other client type is org-scoped — enforced by
    // oauth_clients_personal_org_check below.
    orgId: uuid("org_id"),
    clientId: text("client_id").notNull(),
    supabaseClientId: text("supabase_client_id"),
    clientSecretHash: text("client_secret_hash"),
    clientSecretRef: text("client_secret_ref"),
    type: text().notNull(),
    redirectUris: text("redirect_uris").array().notNull(),
    name: text().notNull(),
    requiresShortSession: boolean("requires_short_session").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: "string" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    index("oauth_clients_client_id_idx")
      .using("btree", table.clientId.asc().nullsLast().op("text_ops"))
      .where(sql`(revoked_at IS NULL)`),
    index("oauth_clients_org_id_idx").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "oauth_clients_org_id_fkey",
    }).onDelete("cascade"),
    unique("oauth_clients_client_id_key").on(table.clientId),
    uniqueIndex("oauth_clients_supabase_client_id_key")
      .using("btree", table.supabaseClientId.asc().nullsLast().op("text_ops"))
      .where(sql`(supabase_client_id IS NOT NULL)`),
    check(
      "oauth_clients_check",
      sql`((type = ANY (ARRAY['public'::text, 'mcp_personal'::text])) AND (client_secret_hash IS NULL) AND (client_secret_ref IS NULL)) OR ((type = 'confidential'::text) AND ((client_secret_hash IS NOT NULL) OR (client_secret_ref IS NOT NULL)))`,
    ),
    check(
      "oauth_clients_type_check",
      sql`type = ANY (ARRAY['public'::text, 'confidential'::text, 'mcp_personal'::text])`,
    ),
    // A personal MCP client is org-less; every other kind is org-scoped (PLA-961 / ADR-055).
    check(
      "oauth_clients_personal_org_check",
      sql`((type = 'mcp_personal'::text) AND (org_id IS NULL)) OR ((type <> 'mcp_personal'::text) AND (org_id IS NOT NULL))`,
    ),
  ],
);

export const outboundWebhookEndpoints = pgTable(
  "outbound_webhook_endpoints",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    url: text().notNull(),
    secret: text().notNull(),
    eventFilters: text("event_filters").array().notNull().default([]),
    isActive: boolean("is_active").default(true).notNull(),
    consecutiveFailures: integer("consecutive_failures").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    lastDeliveryAt: timestamp("last_delivery_at", { withTimezone: true, mode: "string" }),
    lastFailureAt: timestamp("last_failure_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    index("outbound_webhook_endpoints_org_id_idx").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "outbound_webhook_endpoints_org_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("outbound_webhook_endpoints_write_admin", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = outbound_webhook_endpoints.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = outbound_webhook_endpoints.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
    }),
    check("outbound_webhook_endpoints_url_https_check", sql`url ~~ 'https://%'::text`),
    check("outbound_webhook_endpoints_failures_nonneg_check", sql`consecutive_failures >= 0`),
  ],
);

export const outboundWebhookDeliveries = pgTable(
  "outbound_webhook_deliveries",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    endpointId: uuid("endpoint_id").notNull(),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    status: text().default("pending").notNull(),
    attempts: integer().default(0).notNull(),
    lastError: text("last_error"),
    payloadHash: text("payload_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    index("outbound_webhook_deliveries_org_id_idx").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.endpointId],
      foreignColumns: [outboundWebhookEndpoints.id],
      name: "outbound_webhook_deliveries_endpoint_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "outbound_webhook_deliveries_org_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("outbound_webhook_deliveries_read_admin", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = outbound_webhook_deliveries.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
    }),
    check(
      "outbound_webhook_deliveries_status_check",
      sql`status = ANY (ARRAY['pending'::text, 'delivered'::text, 'failed'::text, 'circuit_broken'::text])`,
    ),
    check("outbound_webhook_deliveries_attempts_nonneg_check", sql`attempts >= 0`),
    unique("outbound_webhook_deliveries_endpoint_event_key").on(table.endpointId, table.eventId),
  ],
);

export const givebutterIntegrations = pgTable(
  "givebutter_integrations",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    apiKey: text("api_key").notNull(),
    widgetAccountId: text("widget_account_id"),
    webhookSecret: text("webhook_secret").notNull(),
    webhookId: text("webhook_id"),
    credentialsVaultId: uuid("credentials_vault_id"),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "givebutter_integrations_org_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("givebutter_integrations_write_admin", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = givebutter_integrations.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = givebutter_integrations.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
    }),
    unique("givebutter_integrations_org_id_key").on(table.orgId),
  ],
);

export const exchangeCodes = pgTable(
  "exchange_codes",
  {
    code: text().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    profileId: uuid("profile_id").notNull(),
    clientId: text("client_id").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    returnTo: text("return_to").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    index("exchange_codes_active_idx")
      .using("btree", table.code.asc().nullsLast().op("text_ops"), table.expiresAt.asc().nullsLast().op("text_ops"))
      .where(sql`(redeemed_at IS NULL)`),
    foreignKey({
      columns: [table.clientId],
      foreignColumns: [oauthClients.clientId],
      name: "exchange_codes_client_id_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "exchange_codes_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.profileId],
      foreignColumns: [profiles.id],
      name: "exchange_codes_profile_id_fkey",
    }).onDelete("cascade"),
  ],
);

export const securityEvents = pgTable(
  "security_events",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    profileId: uuid("profile_id"),
    clientId: text("client_id"),
    eventType: text("event_type").notNull(),
    metadata: jsonb(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    index("security_events_org_id_idx").using(
      "btree",
      table.orgId.asc().nullsLast().op("timestamptz_ops"),
      table.createdAt.desc().nullsFirst().op("timestamptz_ops"),
    ),
    foreignKey({
      columns: [table.clientId],
      foreignColumns: [oauthClients.clientId],
      name: "security_events_client_id_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "security_events_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.profileId],
      foreignColumns: [profiles.id],
      name: "security_events_profile_id_fkey",
    }).onDelete("set null"),
  ],
);

export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    tokenHash: text("token_hash").notNull(),
    orgId: uuid("org_id").notNull(),
    profileId: uuid("profile_id").notNull(),
    clientId: text("client_id").notNull(),
    parentId: uuid("parent_id"),
    usedAt: timestamp("used_at", { withTimezone: true, mode: "string" }),
    invalidatedAt: timestamp("invalidated_at", { withTimezone: true, mode: "string" }),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    index("refresh_tokens_chain_idx")
      .using("btree", table.parentId.asc().nullsLast().op("uuid_ops"))
      .where(sql`(invalidated_at IS NULL)`),
    index("refresh_tokens_profile_client_idx").using(
      "btree",
      table.profileId.asc().nullsLast().op("uuid_ops"),
      table.clientId.asc().nullsLast().op("uuid_ops"),
      table.expiresAt.asc().nullsLast().op("uuid_ops"),
    ),
    foreignKey({
      columns: [table.clientId],
      foreignColumns: [oauthClients.clientId],
      name: "refresh_tokens_client_id_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "refresh_tokens_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.parentId],
      foreignColumns: [table.id],
      name: "refresh_tokens_parent_id_fkey",
    }),
    foreignKey({
      columns: [table.profileId],
      foreignColumns: [profiles.id],
      name: "refresh_tokens_profile_id_fkey",
    }).onDelete("cascade"),
    unique("refresh_tokens_token_hash_key").on(table.tokenHash),
  ],
);

export const referrals = pgTable(
  "referrals",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    referrerId: uuid("referrer_id").notNull(),
    referredEmail: text("referred_email").notNull(),
    referredName: text("referred_name"),
    status: text().default("pending").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_referrals_org_created_at").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.createdAt.desc().nullsFirst().op("timestamptz_ops"),
    ),
    index("idx_referrals_referrer").using("btree", table.referrerId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.referrerId],
      foreignColumns: [profiles.id],
      name: "referrals_referrer_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "referrals_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    pgPolicy("referrals_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const adminGoogleTokens = pgTable(
  "admin_google_tokens",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    accessToken: text("access_token").notNull(),
    refreshToken: text("refresh_token").notNull(),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true, mode: "string" }).notNull(),
    grantedScopes: text("granted_scopes").array().default([""]).notNull(),
    credentialsVaultId: uuid("credentials_vault_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_admin_google_tokens_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_admin_google_tokens_user_id").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "admin_google_tokens_org_id_organizations_id_fk",
    }),
    unique("admin_google_tokens_user_id_key").on(table.userId),
    pgPolicy("admin_google_tokens_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const orgGoogleConnections = pgTable(
  "org_google_connections",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    accessToken: text("access_token").notNull(),
    refreshToken: text("refresh_token").notNull(),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true, mode: "string" }).notNull(),
    grantedScopes: text("granted_scopes").array().default([]).notNull(),
    credentialsVaultId: uuid("credentials_vault_id"),
    connectedByUserId: uuid("connected_by_user_id"),
    calendarId: text("calendar_id"),
    calendarName: text("calendar_name"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("org_google_connections_org_id_idx").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "org_google_connections_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    unique("org_google_connections_org_id_key").on(table.orgId),
    pgPolicy("org_google_connections_all_admin", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = org_google_connections.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = org_google_connections.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
    }),
  ],
);

export const adminTeamMembers = pgTable(
  "admin_team_members",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    teamId: uuid("team_id").notNull(),
    userId: uuid("user_id").notNull(),
    role: text().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_admin_team_members_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_admin_team_members_team_id").using("btree", table.teamId.asc().nullsLast().op("uuid_ops")),
    index("idx_admin_team_members_user_id").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "admin_team_members_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.teamId],
      foreignColumns: [adminTeams.id],
      name: "admin_team_members_team_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "admin_team_members_user_id_fkey",
    }),
    unique("admin_team_members_team_id_user_id_key").on(table.teamId, table.userId),
    pgPolicy("admin_team_members_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("admin_team_members_role_check", sql`role = ANY (ARRAY['lead'::text, 'member'::text])`),
  ],
);

export const accountMergeLogs = pgTable(
  "account_merge_logs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    primaryProfileId: uuid("primary_profile_id").notNull(),
    // Nullable: the merged-away account may have had no address (ADR-060).
    mergedProfileEmail: text("merged_profile_email"),
    mergedAuthProvider: text("merged_auth_provider"),
    mergedBy: uuid("merged_by"),
    mergedAt: timestamp("merged_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    details: jsonb(),
  },
  (table) => [
    index("idx_account_merge_logs_primary_profile").using(
      "btree",
      table.primaryProfileId.asc().nullsLast().op("uuid_ops"),
    ),
    foreignKey({
      columns: [table.mergedBy],
      foreignColumns: [profiles.id],
      name: "account_merge_logs_merged_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "account_merge_logs_org_id_fkey",
    }),
    foreignKey({
      columns: [table.primaryProfileId],
      foreignColumns: [profiles.id],
      name: "account_merge_logs_primary_profile_id_fkey",
    }),
    pgPolicy("Admins can insert merge logs", {
      as: "permissive",
      for: "insert",
      to: ["public"],
      withCheck: sql`((org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
    }),
    pgPolicy("Admins can read merge logs", { as: "permissive", for: "select", to: ["public"] }),
  ],
);

export const applications = pgTable(
  "applications",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    year: integer().notNull(),
    whyJoin: text("why_join"),
    burningManExperience: text("burning_man_experience"),
    status: text().default("pending"),
    submittedAt: timestamp("submitted_at", { withTimezone: true, mode: "string" }).defaultNow(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "string" }),
    interviewScheduledAt: timestamp("interview_scheduled_at", { withTimezone: true, mode: "string" }),
    interviewerNotes: jsonb("interviewer_notes").default([]),
    decision: text(),
    decisionMadeAt: timestamp("decision_made_at", { withTimezone: true, mode: "string" }),
    rejectionReason: text("rejection_reason"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    howHeard: text("how_heard"),
    burningManBefore: boolean("burning_man_before"),
    shelterType: text("shelter_type"),
    shelterMates: text("shelter_mates"),
    ticketStatus: text("ticket_status"),
    buildAvailability: text("build_availability"),
    postBurnAvailability: text("post_burn_availability"),
    agreesToPrinciples: boolean("agrees_to_principles").default(false),
    draftStep: integer("draft_step"),
    buildAvailable: boolean("build_available"),
    strikeAvailable: boolean("strike_available"),
    buildSkills: text("build_skills"),
    buildArrival: text("build_arrival"),
    strikeDeparture: text("strike_departure"),
    strikeHelp: text("strike_help"),
    userId: uuid("user_id").notNull(),
    referredByUserId: uuid("referred_by_user_id"),
    reviewedByUserId: uuid("reviewed_by_user_id"),
    decisionMadeByUserId: uuid("decision_made_by_user_id"),
    assignedInterviewerId: uuid("assigned_interviewer_id"),
    interviewedAt: timestamp("interviewed_at", { withTimezone: true, mode: "string" }),
    interviewRedFlags: jsonb("interview_red_flags").default([]),
    socials: text(),
    acknowledgedExpectations: boolean("acknowledged_expectations").default(false),
    customFields: jsonb("custom_fields").default({}),
    commitmentValues: jsonb("commitment_values").default({}),
    orgId: uuid("org_id").notNull(),
    tags: text("tags").array().notNull().default([]),
  },
  (table) => [
    index("idx_applications_assigned_interviewer").using(
      "btree",
      table.assignedInterviewerId.asc().nullsLast().op("uuid_ops"),
    ),
    index("idx_applications_decision_made_by").using(
      "btree",
      table.decisionMadeByUserId.asc().nullsLast().op("uuid_ops"),
    ),
    index("idx_applications_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_applications_referred_by").using("btree", table.referredByUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_applications_reviewed_by").using("btree", table.reviewedByUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_applications_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    index("idx_applications_year_status").using(
      "btree",
      table.year.asc().nullsLast().op("int4_ops"),
      table.status.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.assignedInterviewerId],
      foreignColumns: [profiles.id],
      name: "applications_assigned_interviewer_id_fkey",
    }),
    foreignKey({
      columns: [table.decisionMadeByUserId],
      foreignColumns: [profiles.id],
      name: "applications_decision_made_by_user_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "applications_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.referredByUserId],
      foreignColumns: [profiles.id],
      name: "applications_referred_by_user_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.reviewedByUserId],
      foreignColumns: [profiles.id],
      name: "applications_reviewed_by_user_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "applications_user_id_fkey",
    }).onDelete("cascade"),
    unique("applications_user_id_year_key").on(table.year, table.userId),
    pgPolicy("applications_delete", {
      as: "permissive",
      for: "delete",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = applications.org_id)))))`,
    }),
    pgPolicy("applications_update", { as: "permissive", for: "update", to: ["authenticated"] }),
    pgPolicy("applications_insert", { as: "permissive", for: "insert", to: ["authenticated"] }),
    pgPolicy("applications_select", { as: "permissive", for: "select", to: ["authenticated"] }),
    check(
      "applications_decision_check",
      sql`decision = ANY (ARRAY['approved'::text, 'rejected'::text, 'waitlisted'::text])`,
    ),
    check(
      "applications_status_check",
      sql`status = ANY (ARRAY['draft'::text, 'pending'::text, 'invite_sent'::text, 'interview_scheduled'::text, 'interviewed'::text, 'approved'::text, 'rejected'::text, 'waitlisted'::text, 'spam'::text])`,
    ),
  ],
);

export const adminTeams = pgTable(
  "admin_teams",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    year: integer().notNull(),
    description: text(),
    responsibilities: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_admin_teams_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_admin_teams_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "admin_teams_org_id_organizations_id_fk",
    }),
    pgPolicy("admin_teams_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const applicationAuditLogs = pgTable(
  "application_audit_logs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    applicationId: uuid("application_id").notNull(),
    actorUserId: uuid("actor_user_id"),
    action: text().notNull(),
    details: jsonb().default({}),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_application_audit_logs_actor").using("btree", table.actorUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_application_audit_logs_application").using(
      "btree",
      table.applicationId.asc().nullsLast().op("uuid_ops"),
    ),
    index("idx_application_audit_logs_created").using("btree", table.createdAt.asc().nullsLast().op("timestamptz_ops")),
    index("idx_application_audit_logs_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.applicationId],
      foreignColumns: [applications.id],
      name: "application_audit_logs_application_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "application_audit_logs_org_id_organizations_id_fk",
    }),
    pgPolicy("application_audit_logs_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "application_audit_logs_action_check",
      sql`action = ANY (ARRAY['status_changed'::text, 'note_added'::text, 'message_sent'::text, 'message_received'::text, 'approved'::text, 'rejected'::text, 'interview_invite_sent'::text])`,
    ),
  ],
);

export const applicationNotes = pgTable(
  "application_notes",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    applicationId: uuid("application_id").notNull(),
    orgId: uuid("org_id").notNull(),
    authorId: uuid("author_id").notNull(),
    authorName: text("author_name"),
    body: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_application_notes_app_org").using(
      "btree",
      table.applicationId.asc().nullsLast().op("uuid_ops"),
      table.orgId.asc().nullsLast().op("uuid_ops"),
    ),
    foreignKey({
      columns: [table.applicationId],
      foreignColumns: [applications.id],
      name: "application_notes_application_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "application_notes_org_id_fkey",
    }),
    pgPolicy("application_notes_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const applicationScores = pgTable(
  "application_scores",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    applicationId: uuid("application_id").notNull(),
    orgId: uuid("org_id").notNull(),
    adminId: uuid("admin_id").notNull(),
    adminName: text("admin_name"),
    value: smallint().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_application_scores_app_org").using(
      "btree",
      table.applicationId.asc().nullsLast().op("uuid_ops"),
      table.orgId.asc().nullsLast().op("uuid_ops"),
    ),
    unique("application_scores_app_admin_key").on(table.applicationId, table.adminId),
    foreignKey({
      columns: [table.applicationId],
      foreignColumns: [applications.id],
      name: "application_scores_application_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "application_scores_org_id_fkey",
    }),
    pgPolicy("application_scores_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const applicationMessages = pgTable(
  "application_messages",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    applicationId: uuid("application_id").notNull(),
    direction: text().notNull(),
    fromEmail: text("from_email").notNull(),
    toEmail: text("to_email").notNull(),
    subject: text().notNull(),
    body: text().notNull(),
    resendId: text("resend_id"),
    senderUserId: uuid("sender_user_id"),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }).defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_application_messages_application").using("btree", table.applicationId.asc().nullsLast().op("uuid_ops")),
    index("idx_application_messages_created").using("btree", table.createdAt.asc().nullsLast().op("timestamptz_ops")),
    index("idx_application_messages_direction").using("btree", table.direction.asc().nullsLast().op("text_ops")),
    index("idx_application_messages_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_application_messages_resend_id").using("btree", table.resendId.asc().nullsLast().op("text_ops")),
    foreignKey({
      columns: [table.applicationId],
      foreignColumns: [applications.id],
      name: "application_messages_application_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "application_messages_org_id_organizations_id_fk",
    }),
    pgPolicy("application_messages_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("application_messages_direction_check", sql`direction = ANY (ARRAY['inbound'::text, 'outbound'::text])`),
  ],
);

export const availabilityOverrides = pgTable(
  "availability_overrides",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    interviewerId: uuid("interviewer_id").notNull(),
    overrideDate: date("override_date").notNull(),
    overrideType: text("override_type").notNull(),
    startTime: time("start_time"),
    endTime: time("end_time"),
    reason: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_availability_overrides_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_overrides_date").using(
      "btree",
      table.interviewerId.asc().nullsLast().op("date_ops"),
      table.overrideDate.asc().nullsLast().op("date_ops"),
    ),
    foreignKey({
      columns: [table.interviewerId],
      foreignColumns: [interviewers.id],
      name: "availability_overrides_interviewer_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "availability_overrides_org_id_organizations_id_fk",
    }),
    pgPolicy("availability_overrides_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "availability_overrides_override_type_check",
      sql`override_type = ANY (ARRAY['block'::text, 'available'::text])`,
    ),
    check(
      "override_time_order",
      sql`(override_type = 'block'::text) OR ((start_time IS NOT NULL) AND (end_time IS NOT NULL) AND (start_time < end_time))`,
    ),
  ],
);

export const bikeInventory = pgTable(
  "bike_inventory",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    bikeId: text("bike_id").notNull(),
    typeId: uuid("type_id").notNull(),
    status: text().default("available").notNull(),
    currentRenterId: uuid("current_renter_id"),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    ownershipType: bikeOwnership("ownership_type").default("camp_owned"),
    ownerId: uuid("owner_id"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_bike_inventory_current_renter").using("btree", table.currentRenterId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_inventory_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_inventory_owner").using("btree", table.ownerId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_inventory_status").using("btree", table.status.asc().nullsLast().op("text_ops")),
    index("idx_bike_inventory_type").using("btree", table.typeId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_ownership").using("btree", table.ownershipType.asc().nullsLast().op("enum_ops")),
    foreignKey({
      columns: [table.currentRenterId],
      foreignColumns: [profiles.id],
      name: "bike_inventory_current_renter_id_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "bike_inventory_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.ownerId],
      foreignColumns: [profiles.id],
      name: "bike_inventory_owner_id_fkey",
    }),
    foreignKey({
      columns: [table.typeId],
      foreignColumns: [bikeTypes.id],
      name: "bike_inventory_type_id_fkey",
    }).onDelete("restrict"),
    unique("bike_inventory_bike_id_key").on(table.bikeId),
    pgPolicy("bike_inventory_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "bike_inventory_status_check",
      sql`status = ANY (ARRAY['available'::text, 'rented'::text, 'maintenance'::text, 'retired'::text])`,
    ),
  ],
);

export const bikeRentals = pgTable(
  "bike_rentals",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    memberId: uuid("member_id").notNull(),
    bikeId: uuid("bike_id"),
    typeId: uuid("type_id").notNull(),
    year: integer().default(sql`EXTRACT(year FROM now())`).notNull(),
    status: text().default("pending_waiver").notNull(),
    waiverSignedAt: timestamp("waiver_signed_at", { withTimezone: true, mode: "string" }),
    waiverDocumentId: uuid("waiver_document_id"),
    paymentTransactionId: text("payment_transaction_id"),
    depositPaid: boolean("deposit_paid").default(false),
    depositAmount: numeric("deposit_amount", { precision: 10, scale: 2 }),
    checkedOutAt: timestamp("checked_out_at", { withTimezone: true, mode: "string" }),
    checkedOutBy: uuid("checked_out_by"),
    returnedAt: timestamp("returned_at", { withTimezone: true, mode: "string" }),
    returnedTo: uuid("returned_to"),
    depositStatus: text("deposit_status"),
    damageNotes: text("damage_notes"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_bike_rentals_bike").using("btree", table.bikeId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_checked_out_by").using("btree", table.checkedOutBy.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_member").using("btree", table.memberId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_returned_to").using("btree", table.returnedTo.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_status").using("btree", table.status.asc().nullsLast().op("text_ops")),
    index("idx_bike_rentals_type").using("btree", table.typeId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_waiver_doc").using("btree", table.waiverDocumentId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.bikeId],
      foreignColumns: [bikeInventory.id],
      name: "bike_rentals_bike_id_fkey",
    }),
    foreignKey({
      columns: [table.checkedOutBy],
      foreignColumns: [profiles.id],
      name: "bike_rentals_checked_out_by_fkey",
    }),
    foreignKey({
      columns: [table.memberId],
      foreignColumns: [profiles.id],
      name: "bike_rentals_member_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "bike_rentals_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.returnedTo],
      foreignColumns: [profiles.id],
      name: "bike_rentals_returned_to_fkey",
    }),
    foreignKey({
      columns: [table.typeId],
      foreignColumns: [bikeTypes.id],
      name: "bike_rentals_type_id_fkey",
    }),
    foreignKey({
      columns: [table.waiverDocumentId],
      foreignColumns: [documents.id],
      name: "bike_rentals_waiver_document_id_fkey",
    }),
    pgPolicy("bike_rentals_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "bike_rentals_deposit_status_check",
      sql`deposit_status = ANY (ARRAY['pending'::text, 'refunded'::text, 'forfeited'::text])`,
    ),
    check(
      "bike_rentals_status_check",
      sql`status = ANY (ARRAY['pending_waiver'::text, 'pending_payment'::text, 'reserved'::text, 'checked_out'::text, 'returned'::text, 'cancelled'::text])`,
    ),
  ],
);

export const bikeTypes = pgTable(
  "bike_types",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    description: text(),
    dailyRate: numeric("daily_rate", { precision: 10, scale: 2 }).default("0").notNull(),
    depositAmount: numeric("deposit_amount", { precision: 10, scale: 2 }).default("50.00").notNull(),
    isActive: boolean("is_active").default(true),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_bike_types_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "bike_types_org_id_organizations_id_fk",
    }),
    unique("bike_types_name_key").on(table.name),
    pgPolicy("bike_types_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const bookingLinks = pgTable(
  "booking_links",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    slug: text().notNull(),
    title: text().default("Interview").notNull(),
    description: text(),
    durationMinutes: integer("duration_minutes").default(45).notNull(),
    bufferBeforeMinutes: integer("buffer_before_minutes").default(0).notNull(),
    bufferAfterMinutes: integer("buffer_after_minutes").default(15).notNull(),
    minNoticeHours: integer("min_notice_hours").default(24).notNull(),
    maxDaysAhead: integer("max_days_ahead").default(30).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_booking_links_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "booking_links_org_id_organizations_id_fk",
    }),
    unique("booking_links_slug_key").on(table.slug),
    pgPolicy("booking_links_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const interviewBookingTokens = pgTable(
  "interview_booking_tokens",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    applicationId: uuid("application_id").notNull(),
    token: text().notNull().unique(),
    bookingLinkId: uuid("booking_link_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_booking_tokens_application").using("btree", table.applicationId.asc().nullsLast().op("uuid_ops")),
    index("idx_booking_tokens_token").using("btree", table.token.asc().nullsLast().op("text_ops")),
    index("idx_booking_tokens_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.applicationId],
      foreignColumns: [applications.id],
      name: "interview_booking_tokens_application_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.bookingLinkId],
      foreignColumns: [bookingLinks.id],
      name: "interview_booking_tokens_booking_link_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "interview_booking_tokens_org_id_fkey",
    }).onDelete("cascade"),
  ],
);

export const budgetItems = pgTable(
  "budget_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    category: budgetCategory().default("other").notNull(),
    description: text().notNull(),
    estimatedAmount: numeric("estimated_amount", { precision: 10, scale: 2 }).default("0").notNull(),
    actualAmount: numeric("actual_amount", { precision: 10, scale: 2 }),
    vendorId: uuid("vendor_id"),
    notes: text(),
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_budget_items_category").using("btree", table.category.asc().nullsLast().op("enum_ops")),
    index("idx_budget_items_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_budget_items_vendor").using("btree", table.vendorId.asc().nullsLast().op("uuid_ops")),
    index("idx_budget_items_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "budget_items_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.vendorId],
      foreignColumns: [vendors.id],
      name: "budget_items_vendor_id_fkey",
    }).onDelete("set null"),
    pgPolicy("budget_items_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const campSettings = pgTable(
  "camp_settings",
  {
    key: text().notNull(),
    value: text().notNull(),
    description: text(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedBy: uuid("updated_by"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.key], name: "camp_settings_pkey" }),
    index("idx_camp_settings_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "camp_settings_org_id_organizations_id_fk",
    }),
    pgPolicy("camp_settings_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const campYears = pgTable(
  "camp_years",
  {
    year: integer().notNull(),
    status: text().default("planning").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }),
    finalizedAt: timestamp("finalized_at", { withTimezone: true, mode: "string" }),
    rolledFromYear: integer("rolled_from_year"),
    lessonsLearned: text("lessons_learned"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_camp_years_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_camp_years_rolled_from").using("btree", table.rolledFromYear.asc().nullsLast().op("int4_ops")),
    uniqueIndex("camp_years_one_active_per_org")
      .using("btree", table.orgId.asc().nullsLast().op("uuid_ops"))
      .where(sql`status = 'active'`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "camp_years_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.rolledFromYear, table.orgId],
      foreignColumns: [table.year, table.orgId],
      name: "camp_years_rolled_from_year_fkey",
    }),
    primaryKey({ columns: [table.year, table.orgId], name: "camp_years_pkey" }),
    pgPolicy("camp_years_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("camp_years_status_check", sql`status = ANY (ARRAY['planning'::text, 'active'::text, 'finalized'::text])`),
  ],
);

export const memberCampYears = pgTable(
  "member_camp_years",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    year: integer().notNull(),
    isBuildWeek: boolean("is_build_week"),
    isStrike: boolean("is_strike"),
    arrivalDate: date("arrival_date"),
    arrivalTime: text("arrival_time"),
    buildArrivalDate: date("build_arrival_date"),
    transportMode: transportMode("transport_mode"),
    burnerBusArrivalDate: date("burner_bus_arrival_date"),
    burnerBusArrivalTime: time("burner_bus_arrival_time"),
    burnerAirArrivalDate: date("burner_air_arrival_date"),
    burnerAirArrivalTime: time("burner_air_arrival_time"),
    privatePlaneArrivalDate: date("private_plane_arrival_date"),
    privatePlaneArrivalTime: time("private_plane_arrival_time"),
    departureDate: date("departure_date"),
    departureTime: text("departure_time"),
    departureTransportMode: transportMode("departure_transport_mode"),
    burnerBusDepartureDate: date("burner_bus_departure_date"),
    burnerBusDepartureTime: time("burner_bus_departure_time"),
    burnerAirDepartureDate: date("burner_air_departure_date"),
    burnerAirDepartureTime: time("burner_air_departure_time"),
    privatePlaneDepartureDate: date("private_plane_departure_date"),
    privatePlaneDepartureTime: time("private_plane_departure_time"),
    ticketStatus: ticketStatus("ticket_status"),
    ticketConfirmationNumber: text("ticket_confirmation_number"),
    ticketNotes: text("ticket_notes"),
    hasWillCallTicket: boolean("has_will_call_ticket"),
    vehiclePassStatus: vehiclePassStatus("vehicle_pass_status"),
    wantsBikeRental: boolean("wants_bike_rental"),
    bikeTypePreference: text("bike_type_preference"),
    cookOrCleanPreference: text("cook_or_clean_preference"),
    containerService: text("container_service"),
    containerItemCount: integer("container_item_count"),
    containerShippingNotes: text("container_shipping_notes"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    attendanceResponse: text("attendance_response"),
    orgId: uuid("org_id").notNull(),
    shelterWizardDone: boolean("shelter_wizard_done").default(false).notNull(),
  },
  (table) => [
    index("idx_member_camp_years_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_camp_years_ticket")
      .using("btree", table.ticketStatus.asc().nullsLast().op("enum_ops"))
      .where(sql`(ticket_status IS NOT NULL)`),
    index("idx_member_camp_years_vehicle_pass")
      .using("btree", table.vehiclePassStatus.asc().nullsLast().op("enum_ops"))
      .where(sql`(vehicle_pass_status IS NOT NULL)`),
    index("idx_member_camp_years_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_camp_years_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_camp_years_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "member_camp_years_user_id_fkey",
    }).onDelete("cascade"),
    unique("member_camp_years_user_id_year_org_id_key").on(table.userId, table.year, table.orgId),
    pgPolicy("member_camp_years_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "member_camp_years_attendance_response_check",
      sql`attendance_response = ANY (ARRAY['attending'::text, 'not_attending'::text, 'undecided'::text])`,
    ),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    title: text().notNull(),
    description: text(),
    phase: taskPhase().default("build_week").notNull(),
    priority: taskPriority().default("medium").notNull(),
    status: taskStatus().default("not_started").notNull(),
    team: taskTeam().default("general").notNull(),
    estimatedDurationHours: numeric("estimated_duration_hours", { precision: 4, scale: 1 }),
    dueDate: date("due_date"),
    assigneeId: uuid("assignee_id"),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
    completedBy: uuid("completed_by"),
    dependencies: uuid().array(),
    notes: text(),
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    minPeopleRequired: integer("min_people_required").default(1),
    isSafetyCritical: boolean("is_safety_critical").default(false),
    needsFollowup: boolean("needs_followup").default(false).notNull(),
    resolution: text(),
    sortOrder: integer("sort_order").default(0),
    parentTaskId: uuid("parent_task_id"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_tasks_assignee").using("btree", table.assigneeId.asc().nullsLast().op("uuid_ops")),
    index("idx_tasks_completed_by").using("btree", table.completedBy.asc().nullsLast().op("uuid_ops")),
    index("idx_tasks_due_date").using("btree", table.dueDate.asc().nullsLast().op("date_ops")),
    index("idx_tasks_min_people")
      .using("btree", table.minPeopleRequired.asc().nullsLast().op("int4_ops"))
      .where(sql`(min_people_required > 1)`),
    index("idx_tasks_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_tasks_parent").using("btree", table.parentTaskId.asc().nullsLast().op("uuid_ops")),
    index("idx_tasks_phase").using("btree", table.phase.asc().nullsLast().op("enum_ops")),
    index("idx_tasks_status").using("btree", table.status.asc().nullsLast().op("enum_ops")),
    index("idx_tasks_team").using("btree", table.team.asc().nullsLast().op("enum_ops")),
    index("idx_tasks_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.assigneeId],
      foreignColumns: [profiles.id],
      name: "tasks_assignee_id_fkey",
    }),
    foreignKey({
      columns: [table.completedBy],
      foreignColumns: [profiles.id],
      name: "tasks_completed_by_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "tasks_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.parentTaskId],
      foreignColumns: [table.id],
      name: "tasks_parent_task_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("tasks_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("tasks_no_self_parent", sql`(parent_task_id IS NULL) OR (parent_task_id <> id)`),
  ],
);

export const checkinLog = pgTable(
  "checkin_log",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    checkedOutAt: timestamp("checked_out_at", { withTimezone: true, mode: "string" }),
    type: text(),
    notes: text(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_checkin_log_checked_in_at").using("btree", table.checkedInAt.asc().nullsLast().op("timestamptz_ops")),
    index("idx_checkin_log_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_checkin_log_presence")
      .using("btree", table.checkedInAt.asc().nullsLast().op("timestamptz_ops"))
      .where(sql`(checked_out_at IS NULL)`),
    index("idx_checkin_log_user_id").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "checkin_log_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "checkin_log_user_id_fkey",
    }),
    pgPolicy("checkin_log_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "checkin_log_type_check",
      sql`type = ANY (ARRAY['placement'::text, 'donation'::text, 'lnt'::text, 'general'::text])`,
    ),
  ],
);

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

export const deviceTokens = pgTable(
  "device_tokens",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    token: text().notNull(),
    platform: text().default("ios").notNull(),
    environment: text().default("production").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_device_tokens_active")
      .using("btree", table.isActive.asc().nullsLast().op("bool_ops"))
      .where(sql`(is_active = true)`),
    index("idx_device_tokens_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_device_tokens_platform").using("btree", table.platform.asc().nullsLast().op("text_ops")),
    index("idx_device_tokens_user_id").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "device_tokens_org_id_organizations_id_fk",
    }),
    unique("device_tokens_user_token_unique").on(table.userId, table.token),
    pgPolicy("device_tokens_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const discountCodes = pgTable(
  "discount_codes",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    code: text().notNull(),
    description: text(),
    discountType: text("discount_type").notNull(),
    discountValue: numeric("discount_value", { precision: 10, scale: 2 }).notNull(),
    appliesTo: text("applies_to").array(),
    maxUses: integer("max_uses"),
    currentUses: integer("current_uses").default(0),
    validFrom: timestamp("valid_from", { withTimezone: true, mode: "string" }),
    validUntil: timestamp("valid_until", { withTimezone: true, mode: "string" }),
    year: integer().notNull(),
    isActive: boolean("is_active").default(true),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
    // PLA-939: Givebutter-side linkage for this code (set by Slice 2 when the code is pushed to
    // Givebutter). Nullable — local-only codes carry no linkage until synced.
    givebutterDiscountCodeId: text("givebutter_discount_code_id"),
    givebutterCampaignId: text("givebutter_campaign_id"),
  },
  (table) => [
    index("idx_discount_codes_code")
      .using("btree", table.code.asc().nullsLast().op("text_ops"))
      .where(sql`(is_active = true)`),
    index("idx_discount_codes_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "discount_codes_org_id_organizations_id_fk",
    }),
    unique("discount_codes_code_key").on(table.code),
    pgPolicy("discount_codes_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "discount_codes_discount_type_check",
      sql`discount_type = ANY (ARRAY['fixed'::text, 'percent'::text, 'set_price'::text])`,
    ),
  ],
);

export const discountsApplied = pgTable(
  "discounts_applied",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    year: integer().notNull(),
    discountCodeId: uuid("discount_code_id").notNull(),
    appliedAt: timestamp("applied_at", { withTimezone: true, mode: "string" }).defaultNow(),
    appliedBy: uuid("applied_by"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_discounts_applied_by").using("btree", table.appliedBy.asc().nullsLast().op("uuid_ops")),
    index("idx_discounts_applied_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_discounts_applied_user_year").using(
      "btree",
      table.userId.asc().nullsLast().op("int4_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    index("idx_discounts_applied_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.appliedBy],
      foreignColumns: [profiles.id],
      name: "discounts_applied_applied_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.discountCodeId],
      foreignColumns: [discountCodes.id],
      name: "discounts_applied_discount_code_id_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "discounts_applied_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "discounts_applied_user_id_fkey",
    }).onDelete("cascade"),
    unique("discounts_applied_user_id_year_discount_code_id_key").on(table.userId, table.year, table.discountCodeId),
    pgPolicy("discounts_applied_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const dismissedDuplicates = pgTable(
  "dismissed_duplicates",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    profileIdA: uuid("profile_id_a").notNull(),
    profileIdB: uuid("profile_id_b").notNull(),
    dismissedBy: uuid("dismissed_by"),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("dismissed_duplicates_pair_unique").using(
      "btree",
      sql`LEAST(profile_id_a, profile_id_b)`,
      sql`GREATEST(profile_id_a, profile_id_b)`,
    ),
    foreignKey({
      columns: [table.dismissedBy],
      foreignColumns: [profiles.id],
      name: "dismissed_duplicates_dismissed_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "dismissed_duplicates_org_id_fkey",
    }),
    pgPolicy("Admins can read dismissed duplicates", {
      as: "permissive",
      for: "select",
      to: ["public"],
      using: sql`((org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
    }),
    pgPolicy("Admins can insert dismissed duplicates", { as: "permissive", for: "insert", to: ["public"] }),
    pgPolicy("Admins can delete dismissed duplicates", { as: "permissive", for: "delete", to: ["public"] }),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    givebutterTransactionId: text("givebutter_transaction_id"),
    amount: numeric({ precision: 10, scale: 2 }).notNull(),
    paymentMethod: text("payment_method"),
    paymentStatus: text("payment_status").default("pending"),
    paymentDate: timestamp("payment_date", { withTimezone: true, mode: "string" }),
    rawWebhookData: jsonb("raw_webhook_data"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    userId: uuid("user_id"),
    refundedAt: timestamp("refunded_at", { withTimezone: true, mode: "string" }),
    orgId: uuid("org_id").notNull(),
    crowdedIntentId: text("crowded_intent_id"),
    crowdedPaymentId: text("crowded_payment_id"),
    duesCollectionId: uuid("dues_collection_id"),
    paymentUrl: text("payment_url"),
  },
  (table) => [
    index("idx_payments_date").using("btree", table.paymentDate.asc().nullsLast().op("timestamptz_ops")),
    index("idx_payments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_payments_refunded_at")
      .using("btree", table.refundedAt.asc().nullsLast().op("timestamptz_ops"))
      .where(sql`(refunded_at IS NOT NULL)`),
    index("idx_payments_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "payments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "payments_user_id_fkey",
    }).onDelete("cascade"),
    unique("payments_givebutter_transaction_id_key").on(table.givebutterTransactionId),
    pgPolicy("payments_delete", {
      as: "permissive",
      for: "delete",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = payments.org_id)))))`,
    }),
    pgPolicy("payments_update", { as: "permissive", for: "update", to: ["authenticated"] }),
    pgPolicy("payments_insert", { as: "permissive", for: "insert", to: ["authenticated"] }),
    pgPolicy("payments_select", { as: "permissive", for: "select", to: ["authenticated"] }),
    check(
      "payments_payment_status_check",
      sql`payment_status = ANY (ARRAY['pending'::text, 'succeeded'::text, 'failed'::text, 'refunded'::text])`,
    ),
  ],
);

export const duesPayments = pgTable(
  "dues_payments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    paymentId: uuid("payment_id").notNull(),
    userId: uuid("user_id"),
    description: text().notNull(),
    itemType: text("item_type"),
    price: numeric({ precision: 10, scale: 2 }).notNull(),
    discount: numeric({ precision: 10, scale: 2 }).default("0"),
    total: numeric({ precision: 10, scale: 2 }).notNull(),
    quantity: integer().default(1),
    category: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    givebutterTicketId: text("givebutter_ticket_id"),
    duesType: duesType("dues_type"),
    feeTierId: uuid("fee_tier_id"),
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`),
    paidByUserId: uuid("paid_by_user_id"),
    refunded: boolean().default(false),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_dues_payments_category").using("btree", table.category.asc().nullsLast().op("text_ops")),
    index("idx_dues_payments_fee_tier").using("btree", table.feeTierId.asc().nullsLast().op("uuid_ops")),
    index("idx_dues_payments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_dues_payments_paid_by").using("btree", table.paidByUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_dues_payments_payment").using("btree", table.paymentId.asc().nullsLast().op("uuid_ops")),
    index("idx_dues_payments_refunded")
      .using("btree", table.refunded.asc().nullsLast().op("bool_ops"))
      .where(sql`(refunded = true)`),
    index("idx_dues_payments_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.feeTierId],
      foreignColumns: [feeTiers.id],
      name: "dues_payments_fee_tier_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "dues_payments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.paidByUserId],
      foreignColumns: [profiles.id],
      name: "dues_payments_paid_by_user_id_fkey",
    }),
    foreignKey({
      columns: [table.paymentId],
      foreignColumns: [payments.id],
      name: "payment_line_items_payment_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "payment_line_items_user_id_fkey",
    }).onDelete("set null"),
    unique("dues_payments_givebutter_ticket_id_key").on(table.givebutterTicketId),
    pgPolicy("dues_payments_delete", {
      as: "permissive",
      for: "delete",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = dues_payments.org_id)))))`,
    }),
    pgPolicy("dues_payments_update", { as: "permissive", for: "update", to: ["authenticated"] }),
    pgPolicy("dues_payments_insert", { as: "permissive", for: "insert", to: ["authenticated"] }),
    pgPolicy("dues_payments_select", { as: "permissive", for: "select", to: ["authenticated"] }),
    check(
      "payment_line_items_category_check",
      sql`category = ANY (ARRAY['base_dues'::text, 'rv_dues'::text, 'donation'::text, 'other'::text])`,
    ),
  ],
);

export const documentReminders = pgTable(
  "document_reminders",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    documentId: uuid("document_id").notNull(),
    reminderType: text("reminder_type").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }).defaultNow(),
    openedAt: timestamp("opened_at", { withTimezone: true, mode: "string" }),
    userId: uuid("user_id").notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_document_reminders_document").using("btree", table.documentId.asc().nullsLast().op("uuid_ops")),
    index("idx_document_reminders_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_document_reminders_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.documentId],
      foreignColumns: [documents.id],
      name: "document_reminders_document_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "document_reminders_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "document_reminders_user_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("document_reminders_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "document_reminders_reminder_type_check",
      sql`reminder_type = ANY (ARRAY['initial'::text, '7day'::text, '3day'::text, '1day'::text, 'overdue'::text])`,
    ),
  ],
);

export const documents = pgTable(
  "documents",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    description: text(),
    filePath: text("file_path"),
    documentType: text("document_type").notNull(),
    deadline: date(),
    year: integer().notNull(),
    isActive: boolean("is_active").default(true),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    documensoTemplateId: text("documenso_template_id"),
    requiresEsignature: boolean("requires_esignature").default(false),
    orgId: uuid("org_id").notNull(),
    content: jsonb(),
    source: text().default("uploaded").notNull(),
    version: integer().default(1).notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    index("idx_documents_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_documents_type").using("btree", table.documentType.asc().nullsLast().op("text_ops")),
    index("idx_documents_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "documents_org_id_organizations_id_fk",
    }),
    pgPolicy("documents_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "documents_document_type_check",
      sql`document_type = ANY (ARRAY['required'::text, 'resource'::text, 'waiver'::text, 'culture_contract'::text, 'policy'::text, 'guide'::text, 'announcement'::text])`,
    ),
    check("documents_source_check", sql`source = ANY (ARRAY['uploaded'::text, 'generated'::text])`),
  ],
);

export const emailBroadcastRecipients = pgTable(
  "email_broadcast_recipients",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    broadcastId: uuid("broadcast_id").notNull(),
    userId: uuid("user_id").notNull(),
    email: citext("email").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }).defaultNow(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true, mode: "string" }),
    openedAt: timestamp("opened_at", { withTimezone: true, mode: "string" }),
    clickedAt: timestamp("clicked_at", { withTimezone: true, mode: "string" }),
    bouncedAt: timestamp("bounced_at", { withTimezone: true, mode: "string" }),
    error: text(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_email_broadcast_recipients_broadcast").using(
      "btree",
      table.broadcastId.asc().nullsLast().op("uuid_ops"),
    ),
    index("idx_email_broadcast_recipients_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_email_broadcast_recipients_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.broadcastId],
      foreignColumns: [emailBroadcasts.id],
      name: "email_broadcast_recipients_broadcast_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "email_broadcast_recipients_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "email_broadcast_recipients_user_id_fkey",
    }),
    pgPolicy("email_broadcast_recipients_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const emailBroadcasts = pgTable(
  "email_broadcasts",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    subject: text().notNull(),
    body: text().notNull(),
    filterCriteria: jsonb("filter_criteria"),
    sentBy: uuid("sent_by"),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }),
    recipientCount: integer("recipient_count"),
    year: integer().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    bodyHtml: text("body_html"),
    filters: jsonb().default({}),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_email_broadcasts_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_email_broadcasts_sent_at").using("btree", table.sentAt.asc().nullsLast().op("timestamptz_ops")),
    index("idx_email_broadcasts_sent_by").using("btree", table.sentBy.asc().nullsLast().op("uuid_ops")),
    index("idx_email_broadcasts_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "email_broadcasts_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.sentBy],
      foreignColumns: [profiles.id],
      name: "email_broadcasts_sent_by_fkey",
    }).onDelete("set null"),
    pgPolicy("email_broadcasts_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const feeTiers = pgTable(
  "fee_tiers",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    displayName: text("display_name").notNull(),
    amount: numeric({ precision: 10, scale: 2 }).notNull(),
    year: integer().notNull(),
    isActive: boolean("is_active").default(true),
    guideline: text(),
    description: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
    eligibilityRules: jsonb("eligibility_rules").default([]).notNull(),
  },
  (table) => [
    index("idx_fee_tiers_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "fee_tiers_org_id_organizations_id_fk",
    }),
    unique("fee_tiers_org_name_year_key").on(table.name, table.year, table.orgId),
    pgPolicy("fee_tiers_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const documentSignatures = pgTable(
  "document_signatures",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    documentId: uuid("document_id").notNull(),
    signedAt: timestamp("signed_at", { withTimezone: true, mode: "string" }).defaultNow(),
    ipAddress: text("ip_address"),
    userId: uuid("user_id"),
    signedPdfPath: text("signed_pdf_path"),
    documensoDocumentId: text("documenso_document_id"),
    orgId: uuid("org_id").notNull(),
    signatureImagePath: text("signature_image_path"),
    signatureType: text("signature_type").default("checkbox").notNull(),
    signerName: text("signer_name"),
    applicationId: uuid("application_id"),
  },
  (table) => [
    uniqueIndex("document_signatures_doc_application_uq")
      .using(
        "btree",
        table.documentId.asc().nullsLast().op("uuid_ops"),
        table.applicationId.asc().nullsLast().op("uuid_ops"),
      )
      .where(sql`(application_id IS NOT NULL)`),
    uniqueIndex("document_signatures_doc_user_uq")
      .using("btree", table.documentId.asc().nullsLast().op("uuid_ops"), table.userId.asc().nullsLast().op("uuid_ops"))
      .where(sql`(user_id IS NOT NULL)`),
    index("idx_document_signatures_application")
      .using("btree", table.applicationId.asc().nullsLast().op("uuid_ops"))
      .where(sql`(application_id IS NOT NULL)`),
    index("idx_document_signatures_document").using("btree", table.documentId.asc().nullsLast().op("uuid_ops")),
    index("idx_document_signatures_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_document_signatures_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.applicationId],
      foreignColumns: [applications.id],
      name: "document_signatures_application_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.documentId],
      foreignColumns: [documents.id],
      name: "document_signatures_document_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "document_signatures_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "document_signatures_user_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("document_signatures_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("document_signatures_anchor_chk", sql`(user_id IS NOT NULL) OR (application_id IS NOT NULL)`),
    check(
      "document_signatures_signature_type_check",
      sql`signature_type = ANY (ARRAY['checkbox'::text, 'drawn'::text, 'typed'::text])`,
    ),
  ],
);

export const emailLogs = pgTable(
  "email_logs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    emailType: text("email_type").notNull(),
    broadcastId: uuid("broadcast_id"),
    subject: text().notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }).defaultNow(),
    openedAt: timestamp("opened_at", { withTimezone: true, mode: "string" }),
    clickedAt: timestamp("clicked_at", { withTimezone: true, mode: "string" }),
    userId: uuid("user_id"),
    orgId: uuid("org_id").notNull(),
    sesMessageId: text("ses_message_id"),
    status: text("status").default("sent").notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true, mode: "string" }),
    bouncedAt: timestamp("bounced_at", { withTimezone: true, mode: "string" }),
    complainedAt: timestamp("complained_at", { withTimezone: true, mode: "string" }),
    bounceType: text("bounce_type"),
  },
  (table) => [
    index("idx_email_logs_broadcast").using("btree", table.broadcastId.asc().nullsLast().op("uuid_ops")),
    index("idx_email_logs_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_email_logs_sent_at").using("btree", table.sentAt.asc().nullsLast().op("timestamptz_ops")),
    uniqueIndex("idx_email_logs_ses_message_id")
      .using("btree", table.sesMessageId.asc().nullsLast().op("text_ops"))
      .where(sql`ses_message_id IS NOT NULL`),
    index("idx_email_logs_type").using("btree", table.emailType.asc().nullsLast().op("text_ops")),
    index("idx_email_logs_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.broadcastId],
      foreignColumns: [emailBroadcasts.id],
      name: "email_logs_broadcast_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "email_logs_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "email_logs_user_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("email_logs_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const emailTemplates = pgTable(
  "email_templates",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    templateKey: text("template_key").notNull(),
    subject: text().notNull(),
    bodyRich: jsonb("body_rich").notNull(),
    isActive: boolean("is_active").default(true),
    updatedBy: uuid("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    uniqueIndex("email_templates_org_template_key").using(
      "btree",
      table.orgId.asc().nullsLast().op("text_ops"),
      table.templateKey.asc().nullsLast().op("text_ops"),
    ),
    index("idx_email_templates_updated_by").using("btree", table.updatedBy.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "email_templates_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.updatedBy],
      foreignColumns: [profiles.id],
      name: "email_templates_updated_by_profiles_id_fk",
    }).onDelete("set null"),
    pgPolicy("email_templates_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const emailRetryStatus = pgEnum("email_retry_status", [
  "pending",
  "in_progress",
  "delivered",
  "soft_bounced",
  "hard_bounced",
  "complained",
  "suppressed",
  "dead",
]);

export const emailFailureClass = pgEnum("email_failure_class", [
  "transient",
  "permanent_invalid",
  "permanent_complaint",
  "permanent_suppressed",
]);

export const emailRetries = pgTable(
  "email_retries",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    emailLogId: uuid("email_log_id").references(() => emailLogs.id, { onDelete: "set null" }),
    recipientAddress: text("recipient_address").notNull(),
    status: emailRetryStatus().default("pending").notNull(),
    retryCount: integer("retry_count").default(0).notNull(),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true, mode: "string" }),
    lastSmtpCode: integer("last_smtp_code"),
    lastSmtpMessage: text("last_smtp_message"),
    failureClass: emailFailureClass("failure_class"),
    // Re-sendable content captured at enqueue time (PLA-801) — the retry executor
    // re-sends this stored HTML. Nullable for legacy rows.
    subject: text(),
    html: text(),
    emailType: text("email_type"),
    orgId: uuid("org_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_email_retries_next_retry")
      .using("btree", table.nextRetryAt.asc().nullsLast().op("timestamptz_ops"))
      .where(sql`(status = 'pending'::email_retry_status AND next_retry_at IS NOT NULL)`),
    index("idx_email_retries_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "email_retries_org_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("email_retries_read_admin", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = email_retries.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
    }),
  ],
);

export const suppressedAddresses = pgTable(
  "suppressed_addresses",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    address: text().notNull(),
    reason: text().default("hard_bounce").notNull(),
    suppressedAt: timestamp("suppressed_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    sourceEmailId: uuid("source_email_id"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_suppressed_addresses_address").using("btree", table.address.asc().nullsLast().op("text_ops")),
    index("idx_suppressed_addresses_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    uniqueIndex("uq_suppressed_addresses_org").using(
      "btree",
      table.address.asc().nullsLast().op("text_ops"),
      table.orgId.asc().nullsLast().op("uuid_ops"),
    ),
    foreignKey({
      columns: [table.sourceEmailId],
      foreignColumns: [emailLogs.id],
      name: "suppressed_addresses_source_email_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "suppressed_addresses_org_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("suppressed_addresses_read_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const circuitBreakerState = pgTable("circuit_breaker_state", {
  domain: text().primaryKey().notNull(),
  state: text().default("closed").notNull(),
  failureCount: integer("failure_count").default(0).notNull(),
  successCount: integer("success_count").default(0).notNull(),
  lastFailureAt: timestamp("last_failure_at", { withTimezone: true, mode: "string" }),
  openedAt: timestamp("opened_at", { withTimezone: true, mode: "string" }),
  halfOpenAt: timestamp("half_open_at", { withTimezone: true, mode: "string" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
});

export const feeAssignments = pgTable(
  "fee_assignments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    year: integer().notNull(),
    feeTierId: uuid("fee_tier_id").notNull(),
    assignedAt: timestamp("assigned_at", { withTimezone: true, mode: "string" }).defaultNow(),
    assignedBy: uuid("assigned_by"),
    notes: text(),
    feeType: text("fee_type").default("base"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_fee_assignments_assigned_by").using("btree", table.assignedBy.asc().nullsLast().op("uuid_ops")),
    index("idx_fee_assignments_fee_tier").using("btree", table.feeTierId.asc().nullsLast().op("uuid_ops")),
    index("idx_fee_assignments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_fee_assignments_user_year").using(
      "btree",
      table.userId.asc().nullsLast().op("int4_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    index("idx_fee_assignments_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.assignedBy],
      foreignColumns: [profiles.id],
      name: "fee_assignments_assigned_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.feeTierId],
      foreignColumns: [feeTiers.id],
      name: "fee_assignments_fee_tier_id_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "fee_assignments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "fee_assignments_user_id_fkey",
    }).onDelete("cascade"),
    unique("fee_assignments_user_type_year_unique").on(table.userId, table.year, table.feeType),
    pgPolicy("fee_assignments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("fee_assignments_fee_type_check", sql`fee_type = ANY (ARRAY['base'::text, 'addon'::text])`),
  ],
);

export const givebutterWidgets = pgTable(
  "givebutter_widgets",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    category: text().notNull(),
    tierKey: text("tier_key").default("default").notNull(),
    widgetId: text("widget_id").notNull(),
    label: text(),
    isActive: boolean("is_active").default(true).notNull(),
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_givebutter_widgets_lookup")
      .using(
        "btree",
        table.category.asc().nullsLast().op("int4_ops"),
        table.tierKey.asc().nullsLast().op("int4_ops"),
        table.year.asc().nullsLast().op("int4_ops"),
      )
      .where(sql`(is_active = true)`),
    index("idx_givebutter_widgets_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "givebutter_widgets_org_id_organizations_id_fk",
    }),
    unique("givebutter_widgets_org_category_tier_year_unique").on(
      table.orgId,
      table.category,
      table.tierKey,
      table.year,
    ),
    pgPolicy("givebutter_widgets_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "givebutter_widgets_category_check",
      sql`category = ANY (ARRAY['dues'::text, 'rv_addon'::text, 'donation'::text])`,
    ),
    check("givebutter_widgets_widget_id_check", sql`widget_id ~ '^[a-zA-Z0-9]+$'::text`),
  ],
);

export const givebutterTierMappings = pgTable(
  "givebutter_tier_mappings",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    feeTierId: uuid("fee_tier_id").notNull(),
    campaignId: text("campaign_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_givebutter_tier_mappings_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    uniqueIndex("uq_givebutter_tier_mappings_org_tier").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.feeTierId.asc().nullsLast().op("uuid_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "givebutter_tier_mappings_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.feeTierId],
      foreignColumns: [feeTiers.id],
      name: "givebutter_tier_mappings_fee_tier_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("givebutter_tier_mappings_read_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const interviewBookings = pgTable(
  "interview_bookings",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    bookingLinkId: uuid("booking_link_id").notNull(),
    applicationId: uuid("application_id").notNull(),
    interviewerId: uuid("interviewer_id").notNull(),
    candidateName: text("candidate_name").notNull(),
    candidateEmail: text("candidate_email").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true, mode: "string" }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true, mode: "string" }).notNull(),
    candidateTimezone: text("candidate_timezone").notNull(),
    googleEventId: text("google_event_id"),
    status: text().default("confirmed").notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: "string" }),
    cancelledBy: text("cancelled_by"),
    cancellationReason: text("cancellation_reason"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_bookings_application").using("btree", table.applicationId.asc().nullsLast().op("uuid_ops")),
    index("idx_bookings_interviewer_time")
      .using(
        "btree",
        table.interviewerId.asc().nullsLast().op("timestamptz_ops"),
        table.startsAt.asc().nullsLast().op("timestamptz_ops"),
      )
      .where(sql`(status = 'confirmed'::text)`),
    index("idx_bookings_status").using(
      "btree",
      table.status.asc().nullsLast().op("timestamptz_ops"),
      table.startsAt.asc().nullsLast().op("timestamptz_ops"),
    ),
    index("idx_interview_bookings_booking_link").using("btree", table.bookingLinkId.asc().nullsLast().op("uuid_ops")),
    index("idx_interview_bookings_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.applicationId],
      foreignColumns: [applications.id],
      name: "interview_bookings_application_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.bookingLinkId],
      foreignColumns: [bookingLinks.id],
      name: "interview_bookings_booking_link_id_fkey",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.interviewerId],
      foreignColumns: [interviewers.id],
      name: "interview_bookings_interviewer_id_fkey",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "interview_bookings_org_id_organizations_id_fk",
    }),
    pgPolicy("interview_bookings_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("booking_time_order", sql`starts_at < ends_at`),
    check(
      "interview_bookings_status_check",
      sql`status = ANY (ARRAY['confirmed'::text, 'cancelled'::text, 'completed'::text, 'no_show'::text, 'expired'::text])`,
    ),
  ],
);

export const interviewerAvailability = pgTable(
  "interviewer_availability",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    interviewerId: uuid("interviewer_id").notNull(),
    dayOfWeek: smallint("day_of_week").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    timezone: text().default("America/Los_Angeles").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_availability_interviewer").using("btree", table.interviewerId.asc().nullsLast().op("uuid_ops")),
    index("idx_interviewer_availability_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.interviewerId],
      foreignColumns: [interviewers.id],
      name: "interviewer_availability_interviewer_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "interviewer_availability_org_id_organizations_id_fk",
    }),
    pgPolicy("interviewer_availability_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("availability_time_order", sql`start_time < end_time`),
    check("interviewer_availability_day_of_week_check", sql`(day_of_week >= 0) AND (day_of_week <= 6)`),
  ],
);

export const interviewers = pgTable(
  "interviewers",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    googleCalendarId: text("google_calendar_id").default("primary"),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    externalSchedulingUrl: text("external_scheduling_url"),
    schedulingType: text("scheduling_type").default("google"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_interviewers_active")
      .using("btree", table.isActive.asc().nullsLast().op("bool_ops"))
      .where(sql`(is_active = true)`),
    index("idx_interviewers_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "interviewers_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "interviewers_user_id_fkey",
    }).onDelete("cascade"),
    unique("interviewers_user_id_unique").on(table.userId),
    pgPolicy("interviewers_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "interviewers_scheduling_type_check",
      sql`scheduling_type = ANY (ARRAY['google'::text, 'external'::text, 'manual'::text])`,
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
      table.itemId.asc().nullsLast().op("timestamptz_ops"),
      table.auditedAt.desc().nullsFirst().op("uuid_ops"),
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
    index("idx_kitchen_daily_notes_date").using(
      "btree",
      table.year.asc().nullsLast().op("date_ops"),
      table.date.asc().nullsLast().op("date_ops"),
    ),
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
    unique("kitchen_daily_notes_year_date_key").on(table.year, table.date),
    pgPolicy("kitchen_daily_notes_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const meetingDateOptions = pgTable(
  "meeting_date_options",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    meetingId: uuid("meeting_id").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true, mode: "string" }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true, mode: "string" }),
    location: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_meeting_date_options_meeting").using("btree", table.meetingId.asc().nullsLast().op("uuid_ops")),
    index("idx_meeting_date_options_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.meetingId],
      foreignColumns: [meetings.id],
      name: "meeting_date_options_meeting_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "meeting_date_options_org_id_organizations_id_fk",
    }),
    pgPolicy("meeting_date_options_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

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
    index("idx_menu_items_year_date").using(
      "btree",
      table.year.asc().nullsLast().op("date_ops"),
      table.date.asc().nullsLast().op("date_ops"),
    ),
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

export const meetingRsvps = pgTable(
  "meeting_rsvps",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    meetingId: uuid("meeting_id").notNull(),
    dateOptionId: uuid("date_option_id").notNull(),
    userId: uuid("user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_meeting_rsvps_date_option").using("btree", table.dateOptionId.asc().nullsLast().op("uuid_ops")),
    index("idx_meeting_rsvps_meeting").using("btree", table.meetingId.asc().nullsLast().op("uuid_ops")),
    index("idx_meeting_rsvps_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_meeting_rsvps_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.dateOptionId],
      foreignColumns: [meetingDateOptions.id],
      name: "meeting_rsvps_date_option_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.meetingId],
      foreignColumns: [meetings.id],
      name: "meeting_rsvps_meeting_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "meeting_rsvps_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "meeting_rsvps_user_id_fkey",
    }).onDelete("cascade"),
    unique("meeting_rsvps_meeting_id_user_id_key").on(table.meetingId, table.userId),
    pgPolicy("meeting_rsvps_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const meetings = pgTable(
  "meetings",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    year: integer().default(sql`EXTRACT(year FROM now())`).notNull(),
    title: text().notNull(),
    description: text(),
    isMandatory: boolean("is_mandatory").default(false).notNull(),
    targetGroup: text("target_group").default("all_members").notNull(),
    createdBy: uuid("created_by"),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_meetings_created_by").using("btree", table.createdBy.asc().nullsLast().op("uuid_ops")),
    index("idx_meetings_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_meetings_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [profiles.id],
      name: "meetings_created_by_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "meetings_org_id_organizations_id_fk",
    }),
    pgPolicy("meetings_select_org", {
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
      table.userId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("uuid_ops"),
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
      table.userId.asc().nullsLast().op("int4_ops"),
      table.year.asc().nullsLast().op("uuid_ops"),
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
      table.userId.asc().nullsLast().op("int4_ops"),
      table.year.asc().nullsLast().op("uuid_ops"),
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
      sql`status = ANY (ARRAY['have'::text, 'need'::text, 'nope'::text, 'packed'::text])`,
    ),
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
      table.userId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("uuid_ops"),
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
      sql`status = ANY (ARRAY['have'::text, 'need'::text, 'nope'::text, 'packed'::text])`,
    ),
  ],
);

export const shelters = pgTable(
  "shelters",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text(),
    shelterType: text("shelter_type").notNull(),
    rvLengthFt: integer("rv_length_ft"),
    rvAmperage: integer("rv_amperage"),
    maxOccupants: integer("max_occupants").default(1),
    mapX: integer("map_x"),
    mapY: integer("map_y"),
    year: integer().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    ownerUserId: uuid("owner_user_id").notNull(),
    shelterDescription: text("shelter_description"),
    shelterLengthFt: numeric("shelter_length_ft"),
    shelterWidthFt: numeric("shelter_width_ft"),
    shelterHeightFt: numeric("shelter_height_ft"),
    needsPower: boolean("needs_power").default(false),
    needsPumping: boolean("needs_pumping").default(false),
    orgId: uuid("org_id").notNull(),
    rvDuesPayerUserId: uuid("rv_dues_payer_user_id"),
  },
  (table) => [
    index("idx_shelters_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_shelters_owner").using("btree", table.ownerUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_shelters_rv_dues_payer")
      .using("btree", table.rvDuesPayerUserId.asc().nullsLast().op("uuid_ops"))
      .where(sql`(rv_dues_payer_user_id IS NOT NULL)`),
    index("idx_shelters_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shelters_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.ownerUserId],
      foreignColumns: [profiles.id],
      name: "shelters_owner_user_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.rvDuesPayerUserId],
      foreignColumns: [profiles.id],
      name: "shelters_rv_dues_payer_user_id_fkey",
    }).onDelete("set null"),
    pgPolicy("shelters_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("shelters_rv_amperage_check", sql`rv_amperage = ANY (ARRAY[30, 50])`),
    check(
      "shelters_shelter_type_check",
      sql`shelter_type = ANY (ARRAY['rv'::text, 'shiftpod'::text, 'tent'::text, 'hexayurt'::text, 'other'::text, 'car'::text, 'truck'::text, 'van'::text, 'trailer'::text])`,
    ),
  ],
);

export const memberTagAssignments = pgTable(
  "member_tag_assignments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    tagId: uuid("tag_id").notNull(),
    assignedBy: uuid("assigned_by"),
    assignedAt: timestamp("assigned_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_member_tag_assignments_assigned_by").using("btree", table.assignedBy.asc().nullsLast().op("uuid_ops")),
    index("idx_member_tag_assignments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_tag_assignments_tag").using("btree", table.tagId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_tag_assignments_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.assignedBy],
      foreignColumns: [profiles.id],
      name: "member_tag_assignments_assigned_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_tag_assignments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.tagId],
      foreignColumns: [memberTags.id],
      name: "member_tag_assignments_tag_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "member_tag_assignments_user_id_fkey",
    }).onDelete("cascade"),
    unique("member_tag_assignments_user_id_tag_id_key").on(table.userId, table.tagId),
    pgPolicy("member_tag_assignments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const memberTags = pgTable(
  "member_tags",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    description: text(),
    color: text().default("neutral"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_member_tags_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_tags_org_id_organizations_id_fk",
    }),
    unique("member_tags_name_key").on(table.name),
    pgPolicy("member_tags_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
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

export const notificationLog = pgTable(
  "notification_log",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userIds: uuid("user_ids").array().notNull(),
    category: text().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    data: jsonb().default({}),
    status: text().default("pending"),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }),
    error: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_notification_log_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_notification_log_status")
      .using("btree", table.status.asc().nullsLast().op("text_ops"), table.createdAt.asc().nullsLast().op("text_ops"))
      .where(sql`(status = 'pending'::text)`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "notification_log_org_id_organizations_id_fk",
    }),
    pgPolicy("notification_log_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const orgAbilities = pgTable(
  "org_abilities",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    role: text().notNull(),
    action: text().notNull(),
    subject: text().notNull(),
    conditions: jsonb(),
    inverted: boolean().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    index("idx_org_abilities_org_role").using(
      "btree",
      table.orgId.asc().nullsLast().op("text_ops"),
      table.role.asc().nullsLast().op("text_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "org_abilities_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    pgPolicy("org_abilities_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const orgContent = pgTable(
  "org_content",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    key: text().notNull(),
    valueText: text("value_text"),
    valueRich: jsonb("value_rich"),
    updatedBy: uuid("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    index("idx_org_content_updated_by").using("btree", table.updatedBy.asc().nullsLast().op("uuid_ops")),
    uniqueIndex("org_content_org_id_key_key").using(
      "btree",
      table.orgId.asc().nullsLast().op("text_ops"),
      table.key.asc().nullsLast().op("text_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "org_content_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.updatedBy],
      foreignColumns: [profiles.id],
      name: "org_content_updated_by_profiles_id_fk",
    }).onDelete("set null"),
    pgPolicy("org_content_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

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
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_packing_list_items_category").using("btree", table.categoryId.asc().nullsLast().op("uuid_ops")),
    index("idx_packing_list_items_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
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

export const phoneVerifications = pgTable(
  "phone_verifications",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    phoneNumber: text("phone_number").notNull(),
    countryCode: text("country_code").default("+1"),
    otpCode: text("otp_code"),
    otpExpiresAt: timestamp("otp_expires_at", { withTimezone: true, mode: "string" }),
    verifiedAt: timestamp("verified_at", { withTimezone: true, mode: "string" }),
    verificationAttempts: integer("verification_attempts").default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_phone_verifications_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_phone_verifications_phone").using("btree", table.phoneNumber.asc().nullsLast().op("text_ops")),
    index("idx_phone_verifications_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "phone_verifications_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "phone_verifications_user_id_fkey",
    }).onDelete("cascade"),
    unique("phone_verifications_user_id_key").on(table.userId),
    pgPolicy("phone_verifications_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const playaResources = pgTable(
  "playa_resources",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    title: text().notNull(),
    summary: text(),
    externalUrl: text("external_url"),
    icon: text(),
    category: text().notNull(),
    firstTimerOnly: boolean("first_timer_only").default(false),
    sortOrder: integer("sort_order").default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_playa_resources_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "playa_resources_org_id_organizations_id_fk",
    }),
    pgPolicy("playa_resources_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "playa_resources_category_check",
      sql`category = ANY (ARRAY['principles'::text, 'guides'::text, 'tips'::text, 'newbie'::text])`,
    ),
  ],
);

export const pricingWindows = pgTable(
  "pricing_windows",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    feeTierId: uuid("fee_tier_id").notNull(),
    name: text().notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true, mode: "string" }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true, mode: "string" }).notNull(),
    baseAmount: numeric("base_amount", { precision: 10, scale: 2 }).notNull(),
    minAmount: numeric("min_amount", { precision: 10, scale: 2 }),
    maxAmount: numeric("max_amount", { precision: 10, scale: 2 }),
    year: integer().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_pricing_windows_dates").using(
      "btree",
      table.year.asc().nullsLast().op("timestamptz_ops"),
      table.startsAt.asc().nullsLast().op("int4_ops"),
      table.endsAt.asc().nullsLast().op("timestamptz_ops"),
    ),
    index("idx_pricing_windows_fee_tier").using("btree", table.feeTierId.asc().nullsLast().op("uuid_ops")),
    index("idx_pricing_windows_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.feeTierId],
      foreignColumns: [feeTiers.id],
      name: "pricing_windows_fee_tier_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "pricing_windows_org_id_organizations_id_fk",
    }),
    pgPolicy("pricing_windows_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const profileEditLogs = pgTable(
  "profile_edit_logs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    profileId: uuid("profile_id").notNull(),
    editorUserId: uuid("editor_user_id").notNull(),
    changes: jsonb().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_profile_edit_logs_editor").using("btree", table.editorUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_profile_edit_logs_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_profile_edit_logs_profile").using(
      "btree",
      table.profileId.asc().nullsLast().op("timestamptz_ops"),
      table.createdAt.desc().nullsFirst().op("uuid_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "profile_edit_logs_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.profileId],
      foreignColumns: [profiles.id],
      name: "profile_edit_logs_profile_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("profile_edit_logs_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const pushLogs = pgTable(
  "push_logs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    pushQueueId: uuid("push_queue_id"),
    campaignId: uuid("campaign_id"),
    userId: uuid("user_id").notNull(),
    platform: text().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    payload: jsonb(),
    status: text().notNull(),
    errorMessage: text("error_message"),
    apnsId: text("apns_id"),
    fcmMessageId: text("fcm_message_id"),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_push_logs_campaign").using("btree", table.campaignId.asc().nullsLast().op("uuid_ops")),
    index("idx_push_logs_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_push_logs_sent_at").using("btree", table.sentAt.asc().nullsLast().op("timestamptz_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "push_logs_org_id_organizations_id_fk",
    }),
    pgPolicy("push_logs_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("push_logs_status_check", sql`status = ANY (ARRAY['sent'::text, 'failed'::text, 'bounced'::text])`),
  ],
);

export const pushQueue = pgTable(
  "push_queue",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    campaignId: uuid("campaign_id"),
    userId: uuid("user_id").notNull(),
    platform: text().notNull(),
    token: text().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    data: jsonb().default({}),
    status: text().default("pending").notNull(),
    attempts: integer().default(0).notNull(),
    maxAttempts: integer("max_attempts").default(3).notNull(),
    lastError: text("last_error"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true, mode: "string" }).defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_push_queue_campaign").using("btree", table.campaignId.asc().nullsLast().op("uuid_ops")),
    index("idx_push_queue_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_push_queue_platform").using("btree", table.platform.asc().nullsLast().op("text_ops")),
    index("idx_push_queue_status")
      .using("btree", table.status.asc().nullsLast().op("text_ops"))
      .where(sql`(status = 'pending'::text)`),
    index("idx_push_queue_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "push_queue_org_id_organizations_id_fk",
    }),
    pgPolicy("push_queue_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("push_queue_platform_check", sql`platform = ANY (ARRAY['ios'::text, 'android'::text])`),
    check(
      "push_queue_status_check",
      sql`status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text, 'cancelled'::text])`,
    ),
  ],
);

export const pushSettings = pgTable(
  "push_settings",
  {
    userId: uuid("user_id").primaryKey().notNull(),
    pushEnabled: boolean("push_enabled").default(true),
    quietHoursStart: time("quiet_hours_start").default("22:00:00"),
    quietHoursEnd: time("quiet_hours_end").default("08:00:00"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_push_settings_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "push_settings_org_id_organizations_id_fk",
    }),
    pgPolicy("push_settings_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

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

export const scholarships = pgTable(
  "scholarships",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    promoCode: text("promo_code").notNull(),
    discountAmount: numeric("discount_amount", { precision: 10, scale: 2 }).notNull(),
    reason: text(),
    status: scholarshipStatus().default("assigned").notNull(),
    year: integer().notNull(),
    usedAt: timestamp("used_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    discountCodeId: uuid("discount_code_id"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_scholarships_discount_code").using("btree", table.discountCodeId.asc().nullsLast().op("uuid_ops")),
    index("idx_scholarships_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_scholarships_promo_code").using("btree", table.promoCode.asc().nullsLast().op("text_ops")),
    index("idx_scholarships_status").using("btree", table.status.asc().nullsLast().op("enum_ops")),
    index("idx_scholarships_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    index("idx_scholarships_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.discountCodeId],
      foreignColumns: [discountCodes.id],
      name: "scholarships_discount_code_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "scholarships_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "scholarships_user_id_fkey",
    }).onDelete("cascade"),
    unique("unique_scholarship_per_member_year").on(table.userId, table.year),
    pgPolicy("scholarships_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const shelterAssignments = pgTable(
  "shelter_assignments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    shelterId: uuid("shelter_id").notNull(),
    isOwner: boolean("is_owner").default(false),
    status: text().default("confirmed"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    userId: uuid("user_id").notNull(),
    invitedBy: uuid("invited_by"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_shelter_assignments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_shelter_assignments_shelter").using("btree", table.shelterId.asc().nullsLast().op("uuid_ops")),
    index("idx_shelter_assignments_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shelter_assignments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.shelterId],
      foreignColumns: [shelters.id],
      name: "shelter_assignments_shelter_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "shelter_assignments_user_id_fkey",
    }).onDelete("cascade"),
    unique("shelter_assignments_shelter_id_user_id_key").on(table.shelterId, table.userId),
    pgPolicy("shelter_assignments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "shelter_assignments_status_check",
      sql`status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'invited'::text, 'declined'::text])`,
    ),
  ],
);

export const memberGroups = pgTable(
  "member_groups",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    name: text(),
    leaderProfileId: uuid("leader_profile_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_member_groups_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_groups_leader").using("btree", table.leaderProfileId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_groups_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.leaderProfileId],
      foreignColumns: [profiles.id],
      name: "member_groups_leader_profile_id_fkey",
    }).onDelete("set null"),
    pgPolicy("member_groups_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const memberGroupMembers = pgTable(
  "member_group_members",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    groupId: uuid("group_id").notNull(),
    profileId: uuid("profile_id").notNull(),
    role: text().default("member").notNull(),
    invitedBy: uuid("invited_by"),
    status: text().default("pending").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_member_group_members_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_group_members_group").using("btree", table.groupId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_group_members_profile").using("btree", table.profileId.asc().nullsLast().op("uuid_ops")),
    // A profile can be an ACTIVE member of at most one group per org.
    uniqueIndex("member_group_members_one_active_per_member")
      .on(table.orgId, table.profileId)
      .where(sql`(status = 'active'::text)`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_group_members_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.groupId],
      foreignColumns: [memberGroups.id],
      name: "member_group_members_group_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.profileId],
      foreignColumns: [profiles.id],
      name: "member_group_members_profile_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.invitedBy],
      foreignColumns: [profiles.id],
      name: "member_group_members_invited_by_fkey",
    }).onDelete("set null"),
    unique("member_group_members_group_id_profile_id_key").on(table.groupId, table.profileId),
    pgPolicy("member_group_members_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("member_group_members_role_check", sql`role = ANY (ARRAY['leader'::text, 'member'::text])`),
    check(
      "member_group_members_status_check",
      sql`status = ANY (ARRAY['pending'::text, 'active'::text, 'declined'::text])`,
    ),
  ],
);

export const shiftSignups = pgTable(
  "shift_signups",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    shiftId: uuid("shift_id").notNull(),
    status: text().default("signed_up"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    waitlistedAt: timestamp("waitlisted_at", { withTimezone: true, mode: "string" }),
    canceledAt: timestamp("canceled_at", { withTimezone: true, mode: "string" }),
    userId: uuid("user_id").notNull(),
    signedUpByUserId: uuid("signed_up_by_user_id"),
    role: text().default("volunteer"),
    forceAssigned: boolean("force_assigned").default(false),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_shift_signups_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_shift_signups_role").using("btree", table.role.asc().nullsLast().op("text_ops")),
    index("idx_shift_signups_shift").using("btree", table.shiftId.asc().nullsLast().op("uuid_ops")),
    index("idx_shift_signups_signed_up_by").using("btree", table.signedUpByUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_shift_signups_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    unique("shift_signups_shift_user_unique").on(table.shiftId, table.userId),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shift_signups_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.shiftId],
      foreignColumns: [shifts.id],
      name: "shift_signups_shift_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.signedUpByUserId],
      foreignColumns: [profiles.id],
      name: "shift_signups_signed_up_by_user_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "shift_signups_user_id_fkey",
    }).onDelete("cascade"),
    unique("shift_signups_shift_id_user_id_key").on(table.shiftId, table.userId),
    pgPolicy("shift_signups_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "shift_signups_role_check",
      sql`role = ANY (ARRAY['lead'::text, 'grill_master'::text, 'batter_maker'::text, 'fluffer'::text, 'volunteer'::text, 'water'::text, 'pump_trucks'::text, 'placement'::text, 'power_hookup'::text, 'burn_barrel'::text, 'compost_recycling'::text])`,
    ),
    check(
      "shift_signups_status_check",
      sql`status = ANY (ARRAY['signed_up'::text, 'confirmed'::text, 'completed'::text, 'no_show'::text])`,
    ),
  ],
);

export const shiftTypes = pgTable(
  "shift_types",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    description: text(),
    durationHours: numeric("duration_hours", { precision: 4, scale: 2 }).default("3"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_shift_types_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shift_types_org_id_organizations_id_fk",
    }),
    pgPolicy("shift_types_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const shifts = pgTable(
  "shifts",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    shiftTypeId: uuid("shift_type_id").notNull(),
    shiftDate: date("shift_date").notNull(),
    startTime: time("start_time"),
    endTime: time("end_time"),
    maxSlots: integer("max_slots").default(6),
    notes: text(),
    year: integer().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    isPublished: boolean("is_published").default(true),
    orgId: uuid("org_id").notNull(),
    requiredWorkers: integer("required_workers").default(1).notNull(),
  },
  (table) => [
    index("idx_shifts_date").using("btree", table.shiftDate.asc().nullsLast().op("date_ops")),
    index("idx_shifts_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_shifts_published")
      .using("btree", table.isPublished.asc().nullsLast().op("bool_ops"))
      .where(sql`(is_published = true)`),
    index("idx_shifts_shift_type").using("btree", table.shiftTypeId.asc().nullsLast().op("uuid_ops")),
    index("idx_shifts_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shifts_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.shiftTypeId],
      foreignColumns: [shiftTypes.id],
      name: "shifts_shift_type_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("shifts_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const taskComments = pgTable(
  "task_comments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    taskId: uuid("task_id").notNull(),
    userId: uuid("user_id").notNull(),
    content: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_task_comments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_task_comments_task").using("btree", table.taskId.asc().nullsLast().op("uuid_ops")),
    index("idx_task_comments_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "task_comments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.taskId],
      foreignColumns: [tasks.id],
      name: "task_comments_task_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "task_comments_user_id_fkey",
    }),
    pgPolicy("task_comments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const vendorPayments = pgTable(
  "vendor_payments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    vendorId: uuid("vendor_id").notNull(),
    amount: numeric({ precision: 10, scale: 2 }).notNull(),
    description: text(),
    dueDate: date("due_date"),
    paidDate: date("paid_date"),
    status: paymentStatus().default("pending").notNull(),
    invoiceUrl: text("invoice_url"),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_vendor_payments_due_date").using("btree", table.dueDate.asc().nullsLast().op("date_ops")),
    index("idx_vendor_payments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_vendor_payments_status").using("btree", table.status.asc().nullsLast().op("enum_ops")),
    index("idx_vendor_payments_vendor_id").using("btree", table.vendorId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "vendor_payments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.vendorId],
      foreignColumns: [vendors.id],
      name: "vendor_payments_vendor_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("vendor_payments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const vendorQuotes = pgTable(
  "vendor_quotes",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    vendorId: uuid("vendor_id").notNull(),
    year: integer().notNull(),
    quoteAmount: numeric("quote_amount"),
    priorYearAmount: numeric("prior_year_amount"),
    deadline: date(),
    estimateReceived: boolean("estimate_received").default(false),
    emailSentAt: timestamp("email_sent_at", { withTimezone: true, mode: "string" }),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_vendor_quotes_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_vendor_quotes_vendor_id").using("btree", table.vendorId.asc().nullsLast().op("uuid_ops")),
    index("idx_vendor_quotes_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "vendor_quotes_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.vendorId],
      foreignColumns: [vendors.id],
      name: "vendor_quotes_vendor_id_fkey",
    }).onDelete("cascade"),
    unique("vendor_quotes_vendor_id_year_key").on(table.vendorId, table.year),
    pgPolicy("vendor_quotes_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const vendors = pgTable(
  "vendors",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    serviceType: vendorServiceType("service_type").default("other").notNull(),
    contractUrl: text("contract_url"),
    notes: text(),
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    vendorType: text("vendor_type").default("contractor"),
    onPlayaAddress: text("on_playa_address"),
    website: text(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_vendors_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_vendors_service_type").using("btree", table.serviceType.asc().nullsLast().op("enum_ops")),
    index("idx_vendors_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "vendors_org_id_organizations_id_fk",
    }),
    pgPolicy("vendors_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("vendors_vendor_type_check", sql`vendor_type = ANY (ARRAY['contractor'::text, 'on_playa'::text])`),
  ],
);

export const importantDates = pgTable(
  "important_dates",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    title: text().notNull(),
    description: text(),
    date: date().notNull(),
    category: text(),
    isVisible: boolean("is_visible").default(true),
    year: integer().notNull(),
    notifyDaysBefore: integer("notify_days_before").array(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
    endDate: date("end_date"),
  },
  (table) => [
    index("idx_important_dates_date").using("btree", table.date.asc().nullsLast().op("date_ops")),
    index("idx_important_dates_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_important_dates_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "important_dates_org_id_organizations_id_fk",
    }),
    pgPolicy("important_dates_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "important_dates_category_check",
      sql`category = ANY (ARRAY['dues'::text, 'documents'::text, 'tickets'::text, 'event'::text, 'other'::text, 'system'::text])`,
    ),
    check("important_dates_end_date_check", sql`(end_date IS NULL) OR (end_date >= date)`),
  ],
);

export const waiverTemplates = pgTable(
  "waiver_templates",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    slug: text().notNull(),
    name: text().notNull(),
    description: text(),
    category: text().notNull(),
    content: jsonb().notNull(),
    isSystem: boolean("is_system").default(true).notNull(),
    orgId: uuid("org_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_waiver_templates_category").using("btree", table.category.asc().nullsLast().op("text_ops")),
    index("idx_waiver_templates_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "waiver_templates_org_id_fkey",
    }),
    unique("waiver_templates_slug_key").on(table.slug),
    check(
      "waiver_templates_category_check",
      sql`category = ANY (ARRAY['liability'::text, 'photo_release'::text, 'code_of_conduct'::text, 'medical_consent'::text, 'vehicle_responsibility'::text, 'culture_contract'::text])`,
    ),
  ],
);

export const appConfig = pgTable(
  "app_config",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    campGoogleCalendarId: text("camp_google_calendar_id"),
    campGoogleCalendarName: text("camp_google_calendar_name"),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "app_config_org_id_fkey",
    }).onDelete("cascade"),
    unique("app_config_org_id_unique").on(table.orgId),
    pgPolicy("app_config_insert", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = app_config.org_id) AND (p.role = 'super_admin'::text)))))`,
    }),
    pgPolicy("app_config_update", { as: "permissive", for: "update", to: ["authenticated"] }),
    pgPolicy("app_config_select", { as: "permissive", for: "select", to: ["authenticated"] }),
  ],
);

export const profiles = pgTable(
  "profiles",
  {
    id: uuid().primaryKey().notNull(),
    // Nullable: a roster member may have no address on file (ADR-060). Never unique.
    email: citext("email"),
    phone: text(),
    emergencyContact: text("emergency_contact"),
    birthday: date(),
    profilePhotoPath: text("profile_photo_path"),
    role: text().default("applicant"),
    status: text().default("registered"),
    yearJoined: integer("year_joined"),
    referralCode: varchar("referral_code", { length: 12 }).notNull(),
    dietaryRestrictions: text("dietary_restrictions").array(),
    hasEpipen: boolean("has_epipen").default(false),
    tshirtSize: text("tshirt_size"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    shiftCapabilities: text("shift_capabilities").array().default([""]),
    adminRoles: text("admin_roles").array().default([""]),
    emergencyContactName: text("emergency_contact_name"),
    emergencyContactRelationship: text("emergency_contact_relationship"),
    emergencyContactPhone: text("emergency_contact_phone"),
    adminTitle: text("admin_title"),
    bio: text(),
    is747Alumni: boolean("is_747_alumni").default(false),
    isDeveloper: boolean("is_developer").default(false),
    referredByUserId: uuid("referred_by_user_id"),
    playaName: text("playa_name"),
    homeCity: text("home_city"),
    socialMedia: jsonb("social_media"),
    showSocialsInDirectory: boolean("show_socials_in_directory").default(false),
    emailMarketingOptIn: boolean("email_marketing_opt_in").default(false),
    smsOptIn: boolean("sms_opt_in").default(false),
    whatsappOptIn: boolean("whatsapp_opt_in").default(false),
    marketingOptInAt: timestamp("marketing_opt_in_at", { withTimezone: true, mode: "string" }),
    marketingOptOutAt: timestamp("marketing_opt_out_at", { withTimezone: true, mode: "string" }),
    adminNotificationPrefs: jsonb("admin_notification_prefs").default({}),
    whatsappJoinedAt: timestamp("whatsapp_joined_at", { withTimezone: true, mode: "string" }),
    meownualAcknowledgedAt: timestamp("meownual_acknowledged_at", { withTimezone: true, mode: "string" }),
    bikeRentalInterest: boolean("bike_rental_interest"),
    selectedDuesTier: text("selected_dues_tier"),
    otherAllergies: text("other_allergies"),
    teamInterests: text("team_interests").array().default([""]),
    firstName: text("first_name").default("").notNull(),
    lastName: text("last_name").default("").notNull(),
    name: text().generatedAlwaysAs(sql`
CASE
    WHEN (last_name = ''::text) THEN first_name
    ELSE ((first_name || ' '::text) || last_name)
END`),
    invitedAt: timestamp("invited_at", { withTimezone: true, mode: "string" }),
    notificationsLastSeenAt: timestamp("notifications_last_seen_at", { withTimezone: true, mode: "string" }),
    directoryNameDisplay: text("directory_name_display").default("name").notNull(),
    pushNotificationPrefs: jsonb("push_notification_prefs").default({
      event_updates: true,
      shift_reminders: true,
      document_requests: true,
      payment_reminders: true,
      camp_announcements: true,
    }),
    burningManBefore: boolean("burning_man_before"),
    customFields: jsonb("custom_fields").default({}),
    orgId: uuid("org_id").notNull(),
    supabaseUserId: uuid("supabase_user_id"),
    onboardingPasswordDone: boolean("onboarding_password_done").default(false).notNull(),
    isTestAccount: boolean("is_test_account").default(false).notNull(),
    crowdedContactId: text("crowded_contact_id"),
    crowdedSyncPending: boolean("crowded_sync_pending").default(false),
  },
  (table) => [
    index("idx_profiles_admin_roles").using("gin", table.adminRoles.asc().nullsLast().op("array_ops")),
    index("idx_profiles_email").using("btree", table.email.asc().nullsLast().op("citext_ops")),
    index("idx_profiles_first_name").using("btree", table.firstName.asc().nullsLast().op("text_ops")),
    index("idx_profiles_is_developer")
      .using("btree", table.isDeveloper.asc().nullsLast().op("bool_ops"))
      .where(sql`(is_developer = true)`),
    index("idx_profiles_last_name").using("btree", table.lastName.asc().nullsLast().op("text_ops")),
    index("idx_profiles_name_trgm").using("gin", sql`lower(immutable_unaccent(name))`),
    index("idx_profiles_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_profiles_referred_by").using("btree", table.referredByUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_profiles_role").using("btree", table.role.asc().nullsLast().op("text_ops")),
    index("idx_profiles_shift_capabilities").using("gin", table.shiftCapabilities.asc().nullsLast().op("array_ops")),
    index("idx_profiles_status").using("btree", table.status.asc().nullsLast().op("text_ops")),
    uniqueIndex("profiles_supabase_user_id_org_id_key")
      .using(
        "btree",
        table.supabaseUserId.asc().nullsLast().op("uuid_ops"),
        table.orgId.asc().nullsLast().op("uuid_ops"),
      )
      .where(sql`(supabase_user_id IS NOT NULL)`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "profiles_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.referredByUserId],
      foreignColumns: [table.id],
      name: "profiles_referred_by_user_id_fkey",
    }).onDelete("set null"),
    unique("profiles_referral_code_key").on(table.referralCode),
    pgPolicy("profiles_delete", {
      as: "permissive",
      for: "delete",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (supabase_user_id = current_supabase_user_id()))`,
    }),
    pgPolicy("profiles_update", { as: "permissive", for: "update", to: ["authenticated"] }),
    pgPolicy("profiles_insert", { as: "permissive", for: "insert", to: ["authenticated"] }),
    pgPolicy("profiles_select", { as: "permissive", for: "select", to: ["authenticated"] }),
    check(
      "profiles_directory_name_display_check",
      sql`directory_name_display = ANY (ARRAY['name'::text, 'playa_name'::text, 'both'::text])`,
    ),
    check(
      "profiles_role_check",
      sql`role = ANY (ARRAY['applicant'::text, 'member'::text, 'admin'::text, 'super_admin'::text])`,
    ),
    check(
      "profiles_selected_dues_tier_check",
      sql`selected_dues_tier = ANY (ARRAY['base'::text, 'standard'::text, 'supporter'::text, 'patron'::text])`,
    ),
    check(
      "profiles_status_check",
      sql`status = ANY (ARRAY['registered'::text, 'pending'::text, 'invite_sent'::text, 'interview_scheduled'::text, 'interviewed'::text, 'approved'::text, 'waitlisted'::text, 'active'::text, 'rejected'::text, 'inactive'::text])`,
    ),
  ],
);

export const duesCollections = pgTable(
  "dues_collections",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    title: text().notNull(),
    campYear: integer("camp_year").notNull(),
    crowdedCollectionId: text("crowded_collection_id"),
    status: text().notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    index("idx_dues_collections_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "dues_collections_org_id_organizations_id_fk",
    }),
    unique("dues_collections_crowded_collection_id_key").on(table.crowdedCollectionId),
    check("dues_collections_status_check", sql`status = ANY (ARRAY['draft'::text, 'active'::text, 'closed'::text])`),
  ],
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    keyHash: text("key_hash").notNull(),
    name: text().notNull(),
    scopes: text().array().default([""]).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: "string" }),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    createdByUserId: uuid("created_by_user_id"),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    index("api_keys_key_hash_idx")
      .using("btree", table.keyHash.asc().nullsLast().op("text_ops"))
      .where(sql`(revoked_at IS NULL)`),
    index("api_keys_org_id_idx").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.createdByUserId],
      foreignColumns: [profiles.id],
      name: "api_keys_created_by_user_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "api_keys_org_id_fkey",
    }).onDelete("cascade"),
    unique("api_keys_key_hash_key").on(table.keyHash),
    pgPolicy("api_keys_update", {
      as: "permissive",
      for: "update",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = api_keys.org_id) AND (p.role = 'super_admin'::text)))))`,
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = api_keys.org_id) AND (p.role = 'super_admin'::text)))))`,
    }),
    pgPolicy("api_keys_insert", { as: "permissive", for: "insert", to: ["authenticated"] }),
    pgPolicy("api_keys_select", { as: "permissive", for: "select", to: ["authenticated"] }),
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
      table.locationId.asc().nullsLast().op("int4_ops"),
      table.packingPriority.asc().nullsLast().op("uuid_ops"),
    ),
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
      foreignColumns: [inventoryLocations.id, inventoryLocations.orgId],
      name: "inventory_items_org_location_id_fkey",
    }).onDelete("restrict"),
    pgPolicy("inventory_items_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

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
    unique("inventory_locations_org_id_id_key").on(table.id, table.orgId),
    unique("inventory_locations_org_id_slug_key").on(table.orgId, table.slug),
    pgPolicy("inventory_locations_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

// PLA-852: regional/theme grouping above orgs — the public camp directory's
// browse axis. Public reference data.
export const communities = pgTable(
  "communities",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    slug: text().notNull(),
    description: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("communities_slug_key").on(table.slug),
    pgPolicy("communities_select", { as: "permissive", for: "select", to: ["authenticated"], using: sql`true` }),
  ],
);

export const organizations = pgTable(
  "organizations",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    slug: text().notNull(),
    settings: jsonb().default({}),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    preset: text(),
    customDomain: text("custom_domain"),
    features: jsonb().default({}),
    plan: text().default("free"),
    planExpiresAt: timestamp("plan_expires_at", { withTimezone: true, mode: "string" }),
    ownerSupabaseUserId: uuid("owner_supabase_user_id"),
    onboardingDismissed: boolean("onboarding_dismissed").default(false),
    logoUrl: text("logo_url"),
    heroUrl: text("hero_url"),
    tagline: text(),
    description: text(),
    contactEmail: text("contact_email"),
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    // `created` time of the last Stripe event applied to this org's plan — the
    // monotonic guard against re-applying a redelivered older event (PLA-888).
    lastStripeEventAt: timestamp("last_stripe_event_at", { withTimezone: true, mode: "string" }),
    crowdedOrgId: text("crowded_org_id"),
    crowdedChapterId: text("crowded_chapter_id"),
    financialProvider: text("financial_provider"),
    crowdedStatus: text("crowded_status"),
    authLogoUrl: text("auth_logo_url"),
    authPrimaryColor: text("auth_primary_color"),
    authLegalCopy: text("auth_legal_copy"),
    authCustomDomain: text("auth_custom_domain"),
    authShowPoweredBy: boolean("auth_show_powered_by").default(true).notNull(),
    minMemberShifts: integer("min_member_shifts").default(0).notNull(),
    // PLA-851: public camp directory opt-in + browse grouping.
    publicProfileEnabled: boolean("public_profile_enabled").default(false).notNull(),
    communityId: uuid("community_id"),
  },
  (table) => [
    uniqueIndex("organizations_custom_domain_key").using("btree", table.customDomain.asc().nullsLast().op("text_ops")),
    index("organizations_owner_supabase_user_id_idx")
      .using("btree", table.ownerSupabaseUserId.asc().nullsLast().op("uuid_ops"))
      .where(sql`(owner_supabase_user_id IS NOT NULL)`),
    foreignKey({
      columns: [table.ownerSupabaseUserId],
      foreignColumns: [authUsers.id],
      name: "organizations_owner_supabase_user_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.communityId],
      foreignColumns: [communities.id],
      name: "organizations_community_id_fkey",
    }).onDelete("set null"),
    uniqueIndex("organizations_slug_key").using("btree", table.slug.asc().nullsLast().op("text_ops")),
    unique("organizations_auth_custom_domain_key").on(table.authCustomDomain),
  ],
);

// Legacy camp configuration table. The nullable org_id preserves compatibility
// with older global rows while allowing newer writes to remain org-scoped.
export const campServices = pgTable("camp_services", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  orgId: uuid("org_id"),
  slug: text().notNull(),
  name: text().notNull(),
  description: text(),
  sortOrder: integer("sort_order").default(0).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  hasShifts: boolean("has_shifts").default(false).notNull(),
  hasInventory: boolean("has_inventory").default(false).notNull(),
  hasPlanning: boolean("has_planning").default(false).notNull(),
  hasTasks: boolean("has_tasks").default(false).notNull(),
  navLabel: text("nav_label"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
});

export const webhookLogs = pgTable(
  "webhook_logs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    provider: text().notNull(),
    eventType: text("event_type").notNull(),
    payload: jsonb().notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true, mode: "string" }),
    processingStatus: text("processing_status").default("pending"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
    providerEventId: text("provider_event_id"),
  },
  (table) => [
    index("idx_webhook_logs_created").using("btree", table.createdAt.asc().nullsLast().op("timestamptz_ops")),
    index("idx_webhook_logs_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_webhook_logs_provider").using("btree", table.provider.asc().nullsLast().op("text_ops")),
    uniqueIndex("idx_webhook_logs_provider_event_id_unique")
      .using(
        "btree",
        table.provider.asc().nullsLast().op("text_ops"),
        table.providerEventId.asc().nullsLast().op("text_ops"),
      )
      .where(sql`(provider_event_id IS NOT NULL)`),
    index("idx_webhook_logs_status").using("btree", table.processingStatus.asc().nullsLast().op("text_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "webhook_logs_org_id_organizations_id_fk",
    }),
    pgPolicy("webhook_logs_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "webhook_logs_processing_status_check",
      sql`processing_status = ANY (ARRAY['pending'::text, 'processed'::text, 'failed'::text])`,
    ),
    check(
      "webhook_logs_provider_check",
      sql`provider = ANY (ARRAY['givebutter'::text, 'calcom'::text, 'resend'::text, 'documenso'::text, 'stripe'::text])`,
    ),
  ],
);

export const orgConfigs = pgTable(
  "org_configs",
  {
    orgId: uuid("org_id").primaryKey().notNull(),
    planTier: text("plan_tier"),
    featureFlags: jsonb("feature_flags").default({}).notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "org_configs_org_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("org_configs_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "org_configs_feature_flags_schema",
      sql`jsonschema_validation_errors('{"type":"object","additionalProperties":{"type":"boolean"}}'::json, (feature_flags)::json) = '{}'::text[]`,
    ),
  ],
);

export const campKeys = pgTable(
  "camp_keys",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    key: text().notNull(),
    name: text().default("Default").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
    allowedEmbedOrigins: text("allowed_embed_origins").array(),
  },
  (table) => [
    index("idx_camp_keys_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    uniqueIndex("idx_camp_keys_key").using("btree", table.key.asc().nullsLast().op("text_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "camp_keys_org_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("camp_keys_admin_read", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const pageBlocks = pgTable(
  "page_blocks",
  {
    pageId: text("page_id").primaryKey().notNull(),
    orgId: uuid("org_id"),
    blocks: jsonb().default([]).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedBy: uuid("updated_by"),
  },
  (table) => [
    index("page_blocks_org_id_idx")
      .using("btree", table.orgId.asc().nullsLast().op("uuid_ops"))
      .where(sql`(org_id IS NOT NULL)`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "page_blocks_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.updatedBy],
      foreignColumns: [profiles.id],
      name: "page_blocks_updated_by_fkey",
    }).onDelete("set null"),
    pgPolicy("page_blocks_read_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`((org_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = page_blocks.org_id)))))`,
    }),
    pgPolicy("page_blocks_read_global", { as: "permissive", for: "select", to: ["public"] }),
    check(
      "page_blocks_global_or_scoped",
      sql`((org_id IS NULL) AND (page_id !~ '/'::text) AND (length(page_id) > 0)) OR ((org_id IS NOT NULL) AND (page_id ~~ ((org_id)::text || '/%'::text)) AND (length(page_id) > (length((org_id)::text) + 1)))`,
    ),
  ],
);

export const orgIntegrations = pgTable(
  "org_integrations",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id"),
    scope: text().default("org").notNull(),
    provider: text().notNull(),
    category: text().default("transactional").notNull(),
    credentials: jsonb().default({}).notNull(),
    // ADR-053: credentials are stored in Supabase Vault; this holds the secret UUID.
    // The `credentials` jsonb column is legacy (plaintext/env-key blob) and is
    // dropped after the backfill removes the transitional read fallback.
    credentialsVaultId: uuid("credentials_vault_id"),
    metadata: jsonb().default({}).notNull(),
    isActive: boolean("is_active").default(false).notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_org_integrations_org_id").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    uniqueIndex("org_integrations_org_provider_key").using(
      "btree",
      sql`COALESCE(org_id, '00000000-0000-0000-0000-000000000000'::uuid)`,
      sql`provider`,
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "org_integrations_org_id_fkey",
    }).onDelete("cascade"),
    check(
      "org_integrations_metadata_schema",
      sql`jsonschema_validation_errors('{"type":"object"}'::json, (metadata)::json) = '{}'::text[]`,
    ),
  ],
);

export const rateLimits = pgTable(
  "rate_limits",
  {
    orgId: uuid("org_id").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true, mode: "string" }).notNull(),
    requestCount: integer("request_count").default(1).notNull(),
  },
  (table) => [
    index("idx_rate_limits_window_start").using("btree", table.windowStart.asc().nullsLast().op("timestamptz_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "rate_limits_org_id_fkey",
    }).onDelete("cascade"),
    primaryKey({ columns: [table.orgId, table.windowStart], name: "rate_limits_pkey" }),
  ],
);

// PLA-675 / PLA-674: tier eligibility engine (slice 1) — admin-configurable
// commitments + add-ons that gate which fee tiers a member can pick.
// `fee_tiers.eligibility_rules` (above) references rows here by id/name.

export const commitments = pgTable(
  "commitments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    name: text().notNull(),
    displayName: text("display_name").notNull(),
    description: text(),
    dataType: text("data_type").notNull(),
    minValue: integer("min_value"),
    maxValue: integer("max_value"),
    defaultValue: jsonb("default_value"),
    year: integer().notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("commitments_org_year_idx").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "commitments_org_id_fkey",
    }).onDelete("cascade"),
    unique("commitments_org_id_name_year_key").on(table.orgId, table.name, table.year),
    // Composite unique enables (id, org_id) FK targets on member_commitments to
    // enforce cross-org integrity at the DB level.
    unique("commitments_id_org_id_key").on(table.id, table.orgId),
    check("commitments_data_type_check", sql`data_type = ANY (ARRAY['integer'::text, 'boolean'::text])`),
    pgPolicy("commitments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const memberCommitments = pgTable(
  "member_commitments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    memberId: uuid("member_id").notNull(),
    commitmentId: uuid("commitment_id").notNull(),
    value: jsonb().notNull(),
    year: integer().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("member_commitments_member_idx").using(
      "btree",
      table.memberId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    index("member_commitments_org_idx").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_commitments_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.memberId],
      foreignColumns: [profiles.id],
      name: "member_commitments_member_id_fkey",
    }).onDelete("cascade"),
    // Composite FK targets commitments(id, org_id) so a member_commitment can
    // never reference a commitment from a different org.
    foreignKey({
      columns: [table.commitmentId, table.orgId],
      foreignColumns: [commitments.id, commitments.orgId],
      name: "member_commitments_commitment_id_org_id_fkey",
    }).onDelete("cascade"),
    unique("member_commitments_member_id_commitment_id_year_key").on(table.memberId, table.commitmentId, table.year),
    pgPolicy("member_commitments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const addOns = pgTable(
  "add_ons",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    name: text().notNull(),
    displayName: text("display_name").notNull(),
    description: text(),
    amount: numeric({ precision: 10, scale: 2 }),
    purchaseMethod: text("purchase_method").notNull(),
    externalRef: text("external_ref"),
    countsForTierEligibility: boolean("counts_for_tier_eligibility").default(false).notNull(),
    year: integer().notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("add_ons_org_year_idx").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "add_ons_org_id_fkey",
    }).onDelete("cascade"),
    unique("add_ons_org_id_name_year_key").on(table.orgId, table.name, table.year),
    // Composite unique enables (id, org_id) FK targets on member_add_ons to
    // enforce cross-org integrity at the DB level.
    unique("add_ons_id_org_id_key").on(table.id, table.orgId),
    check(
      "add_ons_purchase_method_check",
      sql`purchase_method = ANY (ARRAY['givebutter'::text, 'crowded'::text, 'none'::text])`,
    ),
    pgPolicy("add_ons_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const memberAddOns = pgTable(
  "member_add_ons",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    memberId: uuid("member_id").notNull(),
    addOnId: uuid("add_on_id").notNull(),
    status: text().notNull(),
    purchasedAt: timestamp("purchased_at", { withTimezone: true, mode: "string" }),
    refundedAt: timestamp("refunded_at", { withTimezone: true, mode: "string" }),
    externalTransactionRef: text("external_transaction_ref"),
    source: text().notNull(),
    attestedBy: uuid("attested_by"),
    year: integer().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("member_add_ons_member_idx").using(
      "btree",
      table.memberId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    index("member_add_ons_addon_idx").using(
      "btree",
      table.addOnId.asc().nullsLast().op("uuid_ops"),
      table.status.asc().nullsLast().op("text_ops"),
    ),
    index("member_add_ons_org_idx").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_add_ons_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.memberId],
      foreignColumns: [profiles.id],
      name: "member_add_ons_member_id_fkey",
    }).onDelete("cascade"),
    // Composite FK targets add_ons(id, org_id) so a member_add_on can never
    // reference an add-on from a different org.
    foreignKey({
      columns: [table.addOnId, table.orgId],
      foreignColumns: [addOns.id, addOns.orgId],
      name: "member_add_ons_add_on_id_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.attestedBy],
      foreignColumns: [profiles.id],
      name: "member_add_ons_attested_by_fkey",
    }),
    unique("member_add_ons_member_id_add_on_id_year_key").on(table.memberId, table.addOnId, table.year),
    check(
      "member_add_ons_status_check",
      sql`status = ANY (ARRAY['pending'::text, 'purchased'::text, 'refunded'::text])`,
    ),
    check("member_add_ons_source_check", sql`source = ANY (ARRAY['webhook'::text, 'admin_attestation'::text])`),
    pgPolicy("member_add_ons_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const bikeFleetAvailability = pgView("bike_fleet_availability", {
  typeId: uuid("type_id"),
  typeName: text("type_name"),
  dailyRate: numeric("daily_rate", { precision: 10, scale: 2 }),
  depositAmount: numeric("deposit_amount", { precision: 10, scale: 2 }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  availableCount: bigint("available_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  fleetCount: bigint("fleet_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  memberStoredCount: bigint("member_stored_count", { mode: "number" }),
}).as(
  sql`SELECT bt.id AS type_id, bt.name AS type_name, bt.daily_rate, bt.deposit_amount, count(bi.id) FILTER (WHERE bi.status = 'available'::text AND bi.ownership_type = 'camp_owned'::bike_ownership) AS available_count, count(bi.id) FILTER (WHERE bi.ownership_type = 'camp_owned'::bike_ownership) AS fleet_count, count(bi.id) FILTER (WHERE bi.ownership_type = 'member_stored'::bike_ownership) AS member_stored_count FROM bike_types bt LEFT JOIN bike_inventory bi ON bi.type_id = bt.id WHERE bt.is_active = true GROUP BY bt.id, bt.name, bt.daily_rate, bt.deposit_amount`,
);

export const budgetSummary = pgView("budget_summary", {
  year: integer(),
  category: budgetCategory("category"),
  orgId: uuid("org_id"),
  totalEstimated: numeric("total_estimated"),
  totalActual: numeric("total_actual"),
  variance: numeric(),
}).as(
  sql`SELECT year, category, org_id, sum(estimated_amount) AS total_estimated, sum(COALESCE(actual_amount, 0::numeric)) AS total_actual, sum(estimated_amount) - sum(COALESCE(actual_amount, 0::numeric)) AS variance FROM budget_items GROUP BY year, category, org_id ORDER BY year DESC, category`,
);

export const budgetTotals = pgView("budget_totals", {
  year: integer(),
  orgId: uuid("org_id"),
  totalBudget: numeric("total_budget"),
  totalSpent: numeric("total_spent"),
  remaining: numeric(),
}).as(
  sql`SELECT year, org_id, sum(estimated_amount) AS total_budget, sum(COALESCE(actual_amount, 0::numeric)) AS total_spent, sum(estimated_amount) - sum(COALESCE(actual_amount, 0::numeric)) AS remaining FROM budget_items GROUP BY year, org_id ORDER BY year DESC`,
);

export const buildWeekTasksByDay = pgView("build_week_tasks_by_day", {
  dueDate: date("due_date"),
  dayName: text("day_name"),
  buildDayNumber: integer("build_day_number"),
  id: uuid(),
  title: text(),
  description: text(),
  team: taskTeam(),
  priority: taskPriority(),
  status: taskStatus(),
  sortOrder: integer("sort_order"),
  assigneeId: uuid("assignee_id"),
  minPeopleRequired: integer("min_people_required"),
  isSafetyCritical: boolean("is_safety_critical"),
  needsFollowup: boolean("needs_followup"),
  notes: text(),
  orgId: uuid("org_id"),
  assigneeName: text("assignee_name"),
}).as(
  sql`SELECT t.due_date, to_char(t.due_date::timestamp with time zone, 'Day'::text) AS day_name, t.due_date - (( SELECT min(tasks.due_date) AS min FROM tasks WHERE tasks.phase = 'build_week'::task_phase AND tasks.year = t.year AND tasks.org_id = t.org_id)) + 1 AS build_day_number, t.id, t.title, t.description, t.team, t.priority, t.status, t.sort_order, t.assignee_id, t.min_people_required, t.is_safety_critical, t.needs_followup, t.notes, t.org_id, p.name AS assignee_name FROM tasks t LEFT JOIN profiles p ON p.id = t.assignee_id WHERE (t.phase = ANY (ARRAY['pre_event'::task_phase, 'build_week'::task_phase])) AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY t.due_date, t.sort_order, t.priority DESC`,
);

export const emailBroadcastStats = pgView("email_broadcast_stats", {
  id: uuid(),
  subject: text(),
  sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }),
  recipientCount: integer("recipient_count"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalSent: bigint("total_sent", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  delivered: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  opened: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  clicked: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  bounced: bigint({ mode: "number" }),
  openRate: numeric("open_rate"),
  clickRate: numeric("click_rate"),
}).as(
  sql`SELECT eb.id, eb.subject, eb.sent_at, eb.recipient_count, count(ebr.id) AS total_sent, count(ebr.delivered_at) AS delivered, count(ebr.opened_at) AS opened, count(ebr.clicked_at) AS clicked, count(ebr.bounced_at) AS bounced, CASE WHEN COALESCE(eb.recipient_count, 0) > 0 THEN round(count(ebr.opened_at)::numeric / eb.recipient_count::numeric * 100::numeric, 1) ELSE 0::numeric END AS open_rate, CASE WHEN count(ebr.opened_at) > 0 THEN round(count(ebr.clicked_at)::numeric / count(ebr.opened_at)::numeric * 100::numeric, 1) ELSE 0::numeric END AS click_rate FROM email_broadcasts eb LEFT JOIN email_broadcast_recipients ebr ON ebr.broadcast_id = eb.id GROUP BY eb.id, eb.subject, eb.sent_at, eb.recipient_count ORDER BY eb.sent_at DESC NULLS LAST`,
);

export const interviewerWorkload = pgView("interviewer_workload", {
  interviewerId: uuid("interviewer_id"),
  interviewerName: text("interviewer_name"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  pendingInterviews: bigint("pending_interviews", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  completedInterviews: bigint("completed_interviews", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalAssigned: bigint("total_assigned", { mode: "number" }),
  lastAssignedAt: timestamp("last_assigned_at", { withTimezone: true, mode: "string" }),
}).as(
  sql`SELECT p.id AS interviewer_id, p.name AS interviewer_name, count(a.id) FILTER (WHERE a.status = ANY (ARRAY['invite_sent'::text, 'interview_scheduled'::text])) AS pending_interviews, count(a.id) FILTER (WHERE a.status = 'interviewed'::text) AS completed_interviews, count(a.id) AS total_assigned, max(a.reviewed_at) AS last_assigned_at FROM profiles p LEFT JOIN applications a ON a.assigned_interviewer_id = p.id AND a.year::numeric = EXTRACT(year FROM CURRENT_DATE) WHERE p.role = 'admin'::text GROUP BY p.id, p.name ORDER BY (count(a.id) FILTER (WHERE a.status = ANY (ARRAY['invite_sent'::text, 'interview_scheduled'::text]))), (max(a.reviewed_at)) NULLS FIRST`,
);

export const memberStoredBikes = pgView("member_stored_bikes", {
  id: uuid(),
  bikeId: text("bike_id"),
  bikeType: text("bike_type"),
  ownerName: text("owner_name"),
  notes: text(),
}).as(
  sql`SELECT bi.id, bi.bike_id, bt.name AS bike_type, p.name AS owner_name, bi.notes FROM bike_inventory bi JOIN bike_types bt ON bt.id = bi.type_id LEFT JOIN profiles p ON p.id = bi.owner_id WHERE bi.ownership_type = 'member_stored'::bike_ownership ORDER BY p.name, bi.bike_id`,
);

export const mobRequiredTasks = pgView("mob_required_tasks", {
  id: uuid(),
  title: text(),
  description: text(),
  phase: taskPhase(),
  priority: taskPriority(),
  status: taskStatus(),
  team: taskTeam(),
  estimatedDurationHours: numeric("estimated_duration_hours", { precision: 4, scale: 1 }),
  dueDate: date("due_date"),
  assigneeId: uuid("assignee_id"),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  completedBy: uuid("completed_by"),
  dependencies: uuid(),
  notes: text(),
  year: integer(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }),
  minPeopleRequired: integer("min_people_required"),
  isSafetyCritical: boolean("is_safety_critical"),
  assigneeName: text("assignee_name"),
  coordinationLevel: text("coordination_level"),
}).as(
  sql`SELECT t.id, t.title, t.description, t.phase, t.priority, t.status, t.team, t.estimated_duration_hours, t.due_date, t.assignee_id, t.completed_at, t.completed_by, t.dependencies, t.notes, t.year, t.created_at, t.updated_at, t.min_people_required, t.is_safety_critical, p.name AS assignee_name, CASE WHEN t.min_people_required >= 8 THEN 'Full Camp Rally'::text WHEN t.min_people_required >= 4 THEN 'Mob Required'::text ELSE 'Standard'::text END AS coordination_level FROM tasks t LEFT JOIN profiles p ON p.id = t.assignee_id WHERE t.min_people_required > 1 AND (t.status <> ALL (ARRAY['completed'::task_status, 'cancelled'::task_status])) AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY t.min_people_required DESC, t.priority DESC`,
);

export const overdueTasks = pgView("overdue_tasks", {
  id: uuid(),
  title: text(),
  description: text(),
  phase: taskPhase(),
  priority: taskPriority(),
  status: taskStatus(),
  team: taskTeam(),
  estimatedDurationHours: numeric("estimated_duration_hours", { precision: 4, scale: 1 }),
  dueDate: date("due_date"),
  assigneeId: uuid("assignee_id"),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  completedBy: uuid("completed_by"),
  dependencies: uuid(),
  notes: text(),
  year: integer(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }),
  minPeopleRequired: integer("min_people_required"),
  isSafetyCritical: boolean("is_safety_critical"),
  assigneeName: text("assignee_name"),
}).as(
  sql`SELECT t.id, t.title, t.description, t.phase, t.priority, t.status, t.team, t.estimated_duration_hours, t.due_date, t.assignee_id, t.completed_at, t.completed_by, t.dependencies, t.notes, t.year, t.created_at, t.updated_at, t.min_people_required, t.is_safety_critical, p.name AS assignee_name FROM tasks t LEFT JOIN profiles p ON p.id = t.assignee_id WHERE t.due_date < CURRENT_DATE AND (t.status <> ALL (ARRAY['completed'::task_status, 'cancelled'::task_status])) AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY t.due_date, t.priority DESC`,
);

export const sapSummary = pgView("sap_summary", {
  year: integer(),
  totalAllocated: integer("total_allocated"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  assignedCount: bigint("assigned_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  remaining: bigint({ mode: "number" }),
  assignments: jsonb(),
}).as(
  sql`SELECT sa.year, alloc.total_allocated, count(sa.id) AS assigned_count, alloc.total_allocated - count(sa.id) AS remaining, array_agg(jsonb_build_object('user_id', sa.user_id, 'name', p.name, 'vehicle', sa.vehicle_description)) AS assignments FROM sap_allocations alloc LEFT JOIN sap_assignments sa ON sa.year = alloc.year LEFT JOIN profiles p ON p.id = sa.user_id GROUP BY sa.year, alloc.total_allocated, alloc.year`,
);

export const shiftDetails = pgView("shift_details", {
  id: uuid(),
  shiftDate: date("shift_date"),
  startTime: time("start_time"),
  endTime: time("end_time"),
  maxSlots: integer("max_slots"),
  notes: text(),
  year: integer(),
  shiftTypeId: uuid("shift_type_id"),
  shiftTypeName: text("shift_type_name"),
  shiftTypeDescription: text("shift_type_description"),
  durationHours: numeric("duration_hours", { precision: 4, scale: 2 }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  currentSignups: bigint("current_signups", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  availableSlots: bigint("available_slots", { mode: "number" }),
}).as(
  sql`SELECT s.id, s.shift_date, s.start_time, s.end_time, s.max_slots, s.notes, s.year, st.id AS shift_type_id, st.name AS shift_type_name, st.description AS shift_type_description, st.duration_hours, count(ss.id) FILTER (WHERE ss.status <> 'cancelled'::text) AS current_signups, s.max_slots - count(ss.id) FILTER (WHERE ss.status <> 'cancelled'::text) AS available_slots FROM shifts s JOIN shift_types st ON s.shift_type_id = st.id LEFT JOIN shift_signups ss ON s.id = ss.shift_id GROUP BY s.id, st.id`,
);

export const shiftEligibilityPool = pgView("shift_eligibility_pool", {
  shiftId: uuid("shift_id"),
  shiftDate: date("shift_date"),
  shiftType: text("shift_type"),
  profileId: uuid("profile_id"),
  memberName: text("member_name"),
  isEligible: boolean("is_eligible"),
}).as(
  sql`SELECT s.id AS shift_id, s.shift_date, st.name AS shift_type, p.id AS profile_id, p.name AS member_name, CASE WHEN cy.arrival_date IS NULL OR cy.departure_date IS NULL THEN false WHEN s.shift_date >= cy.arrival_date AND s.shift_date <= cy.departure_date THEN true ELSE false END AS is_eligible FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year JOIN shifts s ON s.org_id = p.org_id AND s.year = active_cy.year JOIN shift_types st ON st.id = s.shift_type_id AND st.org_id = s.org_id WHERE p.role = ANY (ARRAY['member'::text, 'admin'::text]) ORDER BY s.shift_date, st.name, p.name`,
);

export const taskTree = pgView("task_tree", {
  id: uuid(),
  title: text(),
  parentTaskId: uuid("parent_task_id"),
  team: taskTeam(),
  phase: taskPhase(),
  status: taskStatus(),
  priority: taskPriority(),
  dueDate: date("due_date"),
  sortOrder: integer("sort_order"),
  needsFollowup: boolean("needs_followup"),
  year: integer(),
  depth: integer(),
  path: uuid(),
  parentTitle: text("parent_title"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  childCount: bigint("child_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  completedChildCount: bigint("completed_child_count", { mode: "number" }),
}).as(
  sql`WITH RECURSIVE tree AS ( SELECT tasks.id, tasks.title, tasks.parent_task_id, tasks.team, tasks.phase, tasks.status, tasks.priority, tasks.due_date, tasks.sort_order, tasks.needs_followup, tasks.year, 0 AS depth, ARRAY[tasks.id] AS path FROM tasks WHERE tasks.parent_task_id IS NULL UNION ALL SELECT t.id, t.title, t.parent_task_id, t.team, t.phase, t.status, t.priority, t.due_date, t.sort_order, t.needs_followup, t.year, tree_1.depth + 1, tree_1.path || t.id FROM tasks t JOIN tree tree_1 ON t.parent_task_id = tree_1.id WHERE NOT (t.id = ANY (tree_1.path)) ) SELECT tree.id, tree.title, tree.parent_task_id, tree.team, tree.phase, tree.status, tree.priority, tree.due_date, tree.sort_order, tree.needs_followup, tree.year, tree.depth, tree.path, parent.title AS parent_title, ( SELECT count(*) AS count FROM tasks c WHERE c.parent_task_id = tree.id) AS child_count, ( SELECT count(*) AS count FROM tasks c WHERE c.parent_task_id = tree.id AND c.status = 'completed'::task_status) AS completed_child_count FROM tree LEFT JOIN tasks parent ON parent.id = tree.parent_task_id ORDER BY tree.path, tree.sort_order`,
);

export const tasksByPhase = pgView("tasks_by_phase", {
  phase: taskPhase(),
  status: taskStatus(),
  orgId: uuid("org_id"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  taskCount: bigint("task_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  completedCount: bigint("completed_count", { mode: "number" }),
  totalHours: numeric("total_hours"),
  completedHours: numeric("completed_hours"),
}).as(
  sql`SELECT phase, status, org_id, count(*) AS task_count, count(*) FILTER (WHERE status = 'completed'::task_status) AS completed_count, sum(estimated_duration_hours) AS total_hours, sum(estimated_duration_hours) FILTER (WHERE status = 'completed'::task_status) AS completed_hours FROM tasks GROUP BY phase, status, org_id ORDER BY phase, status`,
);

export const tasksByTeam = pgView("tasks_by_team", {
  team: taskTeam(),
  orgId: uuid("org_id"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalTasks: bigint("total_tasks", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  notStarted: bigint("not_started", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  inProgress: bigint("in_progress", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  completed: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  blocked: bigint({ mode: "number" }),
  totalHours: numeric("total_hours"),
}).as(
  sql`SELECT team, org_id, count(*) AS total_tasks, count(*) FILTER (WHERE status = 'not_started'::task_status) AS not_started, count(*) FILTER (WHERE status = 'in_progress'::task_status) AS in_progress, count(*) FILTER (WHERE status = 'completed'::task_status) AS completed, count(*) FILTER (WHERE status = 'blocked'::task_status) AS blocked, sum(estimated_duration_hours) AS total_hours FROM tasks GROUP BY team, org_id ORDER BY team`,
);

export const userShiftEligibility = pgView("user_shift_eligibility", {
  userId: uuid("user_id"),
  shiftId: uuid("shift_id"),
  shiftDate: date("shift_date"),
  isEligible: boolean("is_eligible"),
  isBuildWeekShift: boolean("is_build_week_shift"),
}).as(
  sql`SELECT p.id AS user_id, s.id AS shift_id, s.shift_date, CASE WHEN cy.arrival_date IS NULL OR cy.departure_date IS NULL THEN false WHEN s.shift_date >= cy.arrival_date AND s.shift_date <= cy.departure_date THEN true ELSE false END AS is_eligible, CASE WHEN cy.is_build_week = true AND s.shift_date < eb.event_start THEN true ELSE false END AS is_build_week_shift FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year CROSS JOIN LATERAL org_event_bounds(p.org_id, active_cy.year) eb JOIN shifts s ON s.org_id = p.org_id AND s.year = active_cy.year WHERE p.status = 'active'::text`,
);

export const vendorPaymentSummary = pgView("vendor_payment_summary", {
  vendorId: uuid("vendor_id"),
  vendorName: text("vendor_name"),
  serviceType: vendorServiceType("service_type"),
  vendorType: text("vendor_type"),
  year: integer(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalPayments: bigint("total_payments", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  paidCount: bigint("paid_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  pendingCount: bigint("pending_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  overdueCount: bigint("overdue_count", { mode: "number" }),
  totalAmount: numeric("total_amount"),
  paidAmount: numeric("paid_amount"),
  outstandingAmount: numeric("outstanding_amount"),
}).as(
  sql`SELECT v.id AS vendor_id, v.name AS vendor_name, v.service_type, v.vendor_type, v.year, count(vp.id) AS total_payments, sum( CASE WHEN vp.status = 'paid'::payment_status THEN 1 ELSE 0 END) AS paid_count, sum( CASE WHEN vp.status = 'pending'::payment_status THEN 1 ELSE 0 END) AS pending_count, sum( CASE WHEN vp.status = 'overdue'::payment_status THEN 1 ELSE 0 END) AS overdue_count, sum(vp.amount) AS total_amount, sum( CASE WHEN vp.status = 'paid'::payment_status THEN vp.amount ELSE 0::numeric END) AS paid_amount, sum( CASE WHEN vp.status = ANY (ARRAY['pending'::payment_status, 'overdue'::payment_status]) THEN vp.amount ELSE 0::numeric END) AS outstanding_amount FROM vendors v LEFT JOIN vendor_payments vp ON vp.vendor_id = v.id GROUP BY v.id, v.name, v.service_type, v.vendor_type, v.year`,
);

export const containerManifest = pgView("container_manifest", {
  orgId: uuid("org_id"),
  id: uuid(),
  name: text(),
  location: text(),
  quantityOnHand: integer("quantity_on_hand"),
  conditionStatus: inventoryCondition("condition_status"),
  packingPriority: integer("packing_priority"),
  loadLast: boolean("load_last"),
  usageCategory: inventoryUsageCategory("usage_category"),
  loadInstruction: text("load_instruction"),
}).as(
  sql`SELECT i.org_id, i.id, i.name, il.slug AS location, i.quantity_on_hand, i.condition_status, i.packing_priority, i.load_last, i.usage_category, CASE WHEN i.load_last = true THEN 'LOAD LAST - Keep Accessible'::text WHEN i.packing_priority < 25 THEN 'Load First'::text WHEN i.packing_priority < 75 THEN 'Normal'::text ELSE 'Load Near End'::text END AS load_instruction FROM inventory_items i JOIN inventory_locations il ON il.id = i.location_id WHERE i.year::numeric = EXTRACT(year FROM CURRENT_DATE) AND il.slug <> 'unknown'::text ORDER BY i.org_id, il.slug, i.packing_priority, i.name`,
);

export const inventoryByLocation = pgView("inventory_by_location", {
  orgId: uuid("org_id"),
  location: text(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  itemCount: bigint("item_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalItems: bigint("total_items", { mode: "number" }),
  totalValue: numeric("total_value"),
}).as(
  sql`SELECT i.org_id, il.slug AS location, count(*) AS item_count, sum(i.quantity_on_hand) AS total_items, sum(i.quantity_on_hand::numeric * COALESCE(i.unit_cost, 0::numeric)) AS total_value FROM inventory_items i JOIN inventory_locations il ON il.id = i.location_id GROUP BY i.org_id, il.slug ORDER BY i.org_id, il.slug`,
);

export const inventoryShoppingList = pgView("inventory_shopping_list", {
  id: uuid(),
  orgId: uuid("org_id"),
  name: text(),
  category: inventoryCategory(),
  quantityOnHand: integer("quantity_on_hand"),
  quantityNeeded: integer("quantity_needed"),
  quantityToBuy: integer("quantity_to_buy"),
  unitCost: numeric("unit_cost", { precision: 10, scale: 2 }),
  estimatedCost: numeric("estimated_cost"),
  purchaseUrl: text("purchase_url"),
  notes: text(),
  location: text(),
  lastAuditedAt: timestamp("last_audited_at", { withTimezone: true, mode: "string" }),
  lastAuditedBy: uuid("last_audited_by"),
}).as(
  sql`SELECT i.id, i.org_id, i.name, i.category, i.quantity_on_hand, i.quantity_needed, GREATEST(0, i.quantity_needed - i.quantity_on_hand) AS quantity_to_buy, i.unit_cost, GREATEST(0, i.quantity_needed - i.quantity_on_hand)::numeric * COALESCE(i.unit_cost, 0::numeric) AS estimated_cost, i.purchase_url, i.notes, il.slug AS location, al.audited_at AS last_audited_at, al.audited_by AS last_audited_by FROM inventory_items i JOIN inventory_locations il ON il.id = i.location_id LEFT JOIN LATERAL ( SELECT inventory_audit_logs.audited_at, inventory_audit_logs.audited_by FROM inventory_audit_logs WHERE inventory_audit_logs.item_id = i.id ORDER BY inventory_audit_logs.audited_at DESC LIMIT 1) al ON true WHERE i.quantity_on_hand < i.quantity_needed ORDER BY i.category, i.name`,
);

export const inventoryByCategory = pgView("inventory_by_category", {
  orgId: uuid("org_id"),
  category: inventoryCategory(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  itemCount: bigint("item_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalItems: bigint("total_items", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  itemsToPurchase: bigint("items_to_purchase", { mode: "number" }),
}).as(
  sql`SELECT org_id, category, count(*) AS item_count, sum(quantity_on_hand) AS total_items, sum( CASE WHEN quantity_on_hand < quantity_needed THEN 1 ELSE 0 END) AS items_to_purchase FROM inventory_items GROUP BY org_id, category ORDER BY org_id, category`,
);

export const duesSummary = pgView("dues_summary", {
  year: integer(),
  duesType: text("dues_type"),
  displayName: text("display_name"),
  tierPrice: numeric("tier_price"),
  orgId: uuid("org_id"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  memberCount: bigint("member_count", { mode: "number" }),
  totalCollected: numeric("total_collected"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  paymentCount: bigint("payment_count", { mode: "number" }),
}).as(
  sql`WITH clean_dues_payments AS ( SELECT dp.id, dp.payment_id, dp.user_id, dp.description, dp.item_type, dp.price, dp.discount, dp.total, dp.quantity, dp.category, dp.created_at, dp.givebutter_ticket_id, dp.dues_type, dp.fee_tier_id, dp.year, dp.paid_by_user_id, dp.refunded, dp.org_id FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE pay.payment_status = 'succeeded'::text AND pay.refunded_at IS NULL AND dp.refunded = false ), active_tiers AS ( SELECT ft.year, ft.org_id, ft.display_name, ft.amount, ft.name AS tier_name, CASE ft.name WHEN 'base'::text THEN 'base_dues'::text WHEN 'standard'::text THEN 'standard_dues'::text WHEN 'supporter'::text THEN 'supporter_dues'::text WHEN 'patron'::text THEN 'patron_dues'::text ELSE NULL::text END AS dues_type_key FROM fee_tiers ft WHERE ft.is_active = true AND (ft.name = ANY (ARRAY['base'::text, 'standard'::text, 'supporter'::text, 'patron'::text])) ) SELECT t.year, t.dues_type_key AS dues_type, t.display_name, t.amount AS tier_price, t.org_id, count(DISTINCT dp.user_id) AS member_count, COALESCE(sum(dp.total), 0::numeric) AS total_collected, count(dp.id) AS payment_count FROM active_tiers t LEFT JOIN clean_dues_payments dp ON dp.dues_type::text = t.dues_type_key AND dp.year = t.year AND dp.org_id = t.org_id GROUP BY t.year, t.tier_name, t.dues_type_key, t.display_name, t.amount, t.org_id UNION ALL SELECT dp.year, dp.dues_type::text AS dues_type, 'Donations'::text AS display_name, NULL::numeric AS tier_price, dp.org_id, count(DISTINCT dp.user_id) AS member_count, COALESCE(sum(dp.total), 0::numeric) AS total_collected, count(dp.id) AS payment_count FROM clean_dues_payments dp WHERE dp.dues_type = 'donation'::dues_type GROUP BY dp.year, dp.dues_type, dp.org_id UNION ALL SELECT dp.year, dp.dues_type::text AS dues_type, 'Other'::text AS display_name, NULL::numeric AS tier_price, dp.org_id, count(DISTINCT dp.user_id) AS member_count, COALESCE(sum(dp.total), 0::numeric) AS total_collected, count(dp.id) AS payment_count FROM clean_dues_payments dp WHERE dp.dues_type = 'other'::dues_type GROUP BY dp.year, dp.dues_type, dp.org_id ORDER BY 1 DESC, 2`,
);

export const liabilityAlerts = pgView("liability_alerts", {
  userId: uuid("user_id"),
  name: text(),
  email: citext("email"),
  phone: text(),
  arrivalDate: date("arrival_date"),
  daysUntilArrival: integer("days_until_arrival"),
  urgency: text(),
  unsignedDocuments: text("unsigned_documents"),
}).as(
  sql`SELECT p.id AS user_id, p.name, p.email, p.phone, cy.arrival_date, cy.arrival_date - CURRENT_DATE AS days_until_arrival, CASE WHEN cy.arrival_date = CURRENT_DATE THEN 'arriving_today'::text WHEN cy.arrival_date = (CURRENT_DATE + 1) THEN 'arriving_tomorrow'::text ELSE 'arriving_soon'::text END AS urgency, COALESCE(( SELECT array_agg(d.name ORDER BY d.name) AS array_agg FROM documents d WHERE d.document_type = 'required'::text AND d.is_active = true AND d.year::numeric = EXTRACT(year FROM CURRENT_DATE) AND NOT (EXISTS ( SELECT 1 FROM document_signatures ds WHERE ds.document_id = d.id AND ds.user_id = p.id))), ARRAY[]::text[]) AS unsigned_documents FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year::numeric = EXTRACT(year FROM CURRENT_DATE) WHERE (p.role = ANY (ARRAY['member'::text, 'admin'::text])) AND cy.arrival_date IS NOT NULL AND cy.arrival_date <= (CURRENT_DATE + '2 days'::interval) AND cy.arrival_date >= CURRENT_DATE AND (EXISTS ( SELECT 1 FROM documents d WHERE d.document_type = 'required'::text AND d.is_active = true AND d.year::numeric = EXTRACT(year FROM CURRENT_DATE) AND NOT (EXISTS ( SELECT 1 FROM document_signatures ds WHERE ds.document_id = d.id AND ds.user_id = p.id)))) ORDER BY cy.arrival_date, p.name`,
);

export const memberCurrentYear = pgView("member_current_year", {
  id: uuid(),
  email: citext("email"),
  phone: text(),
  emergencyContact: text("emergency_contact"),
  birthday: date(),
  profilePhotoPath: text("profile_photo_path"),
  role: text(),
  status: text(),
  yearJoined: integer("year_joined"),
  referralCode: varchar("referral_code", { length: 12 }),
  dietaryRestrictions: text("dietary_restrictions"),
  hasEpipen: boolean("has_epipen"),
  tshirtSize: text("tshirt_size"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }),
  shiftCapabilities: text("shift_capabilities"),
  adminRoles: text("admin_roles"),
  emergencyContactName: text("emergency_contact_name"),
  emergencyContactRelationship: text("emergency_contact_relationship"),
  emergencyContactPhone: text("emergency_contact_phone"),
  adminTitle: text("admin_title"),
  bio: text(),
  is747Alumni: boolean("is_747_alumni"),
  isDeveloper: boolean("is_developer"),
  referredByUserId: uuid("referred_by_user_id"),
  playaName: text("playa_name"),
  homeCity: text("home_city"),
  socialMedia: jsonb("social_media"),
  showSocialsInDirectory: boolean("show_socials_in_directory"),
  emailMarketingOptIn: boolean("email_marketing_opt_in"),
  smsOptIn: boolean("sms_opt_in"),
  whatsappOptIn: boolean("whatsapp_opt_in"),
  marketingOptInAt: timestamp("marketing_opt_in_at", { withTimezone: true, mode: "string" }),
  marketingOptOutAt: timestamp("marketing_opt_out_at", { withTimezone: true, mode: "string" }),
  adminNotificationPrefs: jsonb("admin_notification_prefs"),
  whatsappJoinedAt: timestamp("whatsapp_joined_at", { withTimezone: true, mode: "string" }),
  meownualAcknowledgedAt: timestamp("meownual_acknowledged_at", { withTimezone: true, mode: "string" }),
  bikeRentalInterest: boolean("bike_rental_interest"),
  selectedDuesTier: text("selected_dues_tier"),
  otherAllergies: text("other_allergies"),
  teamInterests: text("team_interests"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  name: text(),
  invitedAt: timestamp("invited_at", { withTimezone: true, mode: "string" }),
  directoryNameDisplay: text("directory_name_display"),
  pushNotificationPrefs: jsonb("push_notification_prefs"),
  burningManBefore: boolean("burning_man_before"),
  campYear: integer("camp_year"),
  isBuildWeek: boolean("is_build_week"),
  isStrike: boolean("is_strike"),
  arrivalDate: date("arrival_date"),
  arrivalTime: text("arrival_time"),
  buildArrivalDate: date("build_arrival_date"),
  transportMode: transportMode("transport_mode"),
  burnerBusArrivalDate: date("burner_bus_arrival_date"),
  burnerBusArrivalTime: time("burner_bus_arrival_time"),
  burnerAirArrivalDate: date("burner_air_arrival_date"),
  burnerAirArrivalTime: time("burner_air_arrival_time"),
  privatePlaneArrivalDate: date("private_plane_arrival_date"),
  privatePlaneArrivalTime: time("private_plane_arrival_time"),
  departureDate: date("departure_date"),
  departureTime: text("departure_time"),
  departureTransportMode: transportMode("departure_transport_mode"),
  burnerBusDepartureDate: date("burner_bus_departure_date"),
  burnerBusDepartureTime: time("burner_bus_departure_time"),
  burnerAirDepartureDate: date("burner_air_departure_date"),
  burnerAirDepartureTime: time("burner_air_departure_time"),
  privatePlaneDepartureDate: date("private_plane_departure_date"),
  privatePlaneDepartureTime: time("private_plane_departure_time"),
  ticketStatus: ticketStatus("ticket_status"),
  ticketConfirmationNumber: text("ticket_confirmation_number"),
  ticketNotes: text("ticket_notes"),
  hasWillCallTicket: boolean("has_will_call_ticket"),
  wantsBikeRental: boolean("wants_bike_rental"),
  bikeTypePreference: text("bike_type_preference"),
  cookOrCleanPreference: text("cook_or_clean_preference"),
  containerService: text("container_service"),
  containerItemCount: integer("container_item_count"),
  containerShippingNotes: text("container_shipping_notes"),
  isAttendingThisYear: boolean("is_attending_this_year"),
  attendanceResponse: text("attendance_response"),
}).as(
  sql`SELECT p.id, p.email, p.phone, p.emergency_contact, p.birthday, p.profile_photo_path, p.role, p.status, p.year_joined, p.referral_code, p.dietary_restrictions, p.has_epipen, p.tshirt_size, p.created_at, p.updated_at, p.shift_capabilities, p.admin_roles, p.emergency_contact_name, p.emergency_contact_relationship, p.emergency_contact_phone, p.admin_title, p.bio, p.is_747_alumni, p.is_developer, p.referred_by_user_id, p.playa_name, p.home_city, p.social_media, p.show_socials_in_directory, p.email_marketing_opt_in, p.sms_opt_in, p.whatsapp_opt_in, p.marketing_opt_in_at, p.marketing_opt_out_at, p.admin_notification_prefs, p.whatsapp_joined_at, p.meownual_acknowledged_at, p.bike_rental_interest, p.selected_dues_tier, p.other_allergies, p.team_interests, p.first_name, p.last_name, p.name, p.invited_at, p.directory_name_display, p.push_notification_prefs, p.burning_man_before, cy.year AS camp_year, cy.is_build_week, cy.is_strike, cy.arrival_date, cy.arrival_time, cy.build_arrival_date, cy.transport_mode, cy.burner_bus_arrival_date, cy.burner_bus_arrival_time, cy.burner_air_arrival_date, cy.burner_air_arrival_time, cy.private_plane_arrival_date, cy.private_plane_arrival_time, cy.departure_date, cy.departure_time, cy.departure_transport_mode, cy.burner_bus_departure_date, cy.burner_bus_departure_time, cy.burner_air_departure_date, cy.burner_air_departure_time, cy.private_plane_departure_date, cy.private_plane_departure_time, cy.ticket_status, cy.ticket_confirmation_number, cy.ticket_notes, cy.has_will_call_ticket, cy.wants_bike_rental, cy.bike_type_preference, cy.cook_or_clean_preference, cy.container_service, cy.container_item_count, cy.container_shipping_notes, cy.attendance_response = 'attending'::text AS is_attending_this_year, cy.attendance_response FROM profiles p LEFT JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id AND cy.year = ( SELECT ac.year FROM camp_years ac WHERE ac.org_id = p.org_id AND ac.status = 'active'::text ORDER BY ac.year DESC LIMIT 1)`,
);

export const shiftGapMembers = pgView("shift_gap_members", {
  userId: uuid("user_id"),
  name: text(),
  email: citext("email"),
  phone: text(),
  arrivalDate: date("arrival_date"),
  departureDate: date("departure_date"),
  daysAttending: integer("days_attending"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  shiftCount: bigint("shift_count", { mode: "number" }),
}).as(
  sql`SELECT p.id AS user_id, p.name, p.email, p.phone, cy.arrival_date, cy.departure_date, cy.departure_date - cy.arrival_date AS days_attending, sc.shift_count FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year CROSS JOIN LATERAL ( SELECT count(*) AS shift_count FROM shift_signups ss JOIN shifts sh ON sh.id = ss.shift_id AND sh.org_id = p.org_id AND sh.year = active_cy.year WHERE ss.user_id = p.id AND ss.org_id = p.org_id AND ss.canceled_at IS NULL) sc WHERE (p.role = ANY (ARRAY['member'::text, 'admin'::text])) AND p.status = 'active'::text AND cy.arrival_date IS NOT NULL AND cy.departure_date IS NOT NULL AND sc.shift_count = 0 ORDER BY p.name`,
);

export const ticketGaps = pgView("ticket_gaps", {
  userId: uuid("user_id"),
  name: text(),
  email: citext("email"),
  ticketStatus: ticketStatus("ticket_status"),
  memberStatus: text("member_status"),
  applicationStatus: text("application_status"),
}).as(
  sql`SELECT p.id AS user_id, p.name, p.email, cy.ticket_status, p.status AS member_status, a.status AS application_status FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year::numeric = EXTRACT(year FROM CURRENT_DATE) LEFT JOIN applications a ON a.user_id = p.id AND a.year::numeric = EXTRACT(year FROM CURRENT_DATE) WHERE (cy.ticket_status = 'need_ticket'::ticket_status OR cy.ticket_status IS NULL) AND (p.status = 'active'::text OR a.status = 'approved'::text) ORDER BY p.name`,
);

export const userPaymentBreakdown = pgView("user_payment_breakdown", {
  userId: uuid("user_id"),
  name: text(),
  email: citext("email"),
  year: integer(),
  baseDuesOwed: numeric("base_dues_owed"),
  addonDuesOwed: numeric("addon_dues_owed"),
  baseDuesPaid: numeric("base_dues_paid"),
  rvDuesPaid: numeric("rv_dues_paid"),
  donationsPaid: numeric("donations_paid"),
}).as(
  sql`SELECT id AS user_id, name, email, EXTRACT(year FROM now())::integer AS year, COALESCE(( SELECT sum(ft.amount) AS sum FROM fee_assignments fa JOIN fee_tiers ft ON ft.id = fa.fee_tier_id WHERE fa.user_id = p.id AND fa.year = EXTRACT(year FROM now())::integer AND fa.fee_type = 'base'::text), 0::numeric) AS base_dues_owed, COALESCE(( SELECT sum(ft.amount) AS sum FROM fee_assignments fa JOIN fee_tiers ft ON ft.id = fa.fee_tier_id WHERE fa.user_id = p.id AND fa.year = EXTRACT(year FROM now())::integer AND fa.fee_type = 'addon'::text), 0::numeric) AS addon_dues_owed, COALESCE(( SELECT sum(dp.total) AS sum FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE dp.user_id = p.id AND dp.dues_type = 'base_dues'::dues_type AND pay.payment_status = 'succeeded'::text AND dp.year = EXTRACT(year FROM now())::integer), 0::numeric) AS base_dues_paid, COALESCE(( SELECT sum(dp.total) AS sum FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE dp.user_id = p.id AND (dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])) AND pay.payment_status = 'succeeded'::text AND dp.year = EXTRACT(year FROM now())::integer), 0::numeric) AS rv_dues_paid, COALESCE(( SELECT sum(dp.total) AS sum FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE dp.user_id = p.id AND dp.dues_type = 'donation'::dues_type AND pay.payment_status = 'succeeded'::text AND dp.year = EXTRACT(year FROM now())::integer), 0::numeric) AS donations_paid FROM profiles p`,
);

export const userPaymentStatus = pgView("user_payment_status", {
  userId: uuid("user_id"),
  orgId: uuid("org_id"),
  name: text(),
  email: citext("email"),
  year: integer(),
  amountOwed: numeric("amount_owed"),
  amountPaid: numeric("amount_paid"),
  balance: numeric(),
  paymentStatus: text("payment_status"),
}).as(
  sql`SELECT p.id AS user_id, p.org_id, p.name, p.email, cy.year, amt.owed AS amount_owed, amt.paid AS amount_paid, COALESCE(amt.owed, 0::numeric) - COALESCE(amt.paid, 0::numeric) AS balance, get_payment_status(p.id, cy.year) AS payment_status FROM profiles p LEFT JOIN LATERAL (SELECT c.year FROM camp_years c WHERE c.org_id = p.org_id AND c.status = 'active' ORDER BY c.year DESC LIMIT 1) cy ON true LEFT JOIN LATERAL (SELECT get_amount_owed(p.id, cy.year) AS owed, get_amount_paid(p.id, cy.year) AS paid) amt ON true`,
);

export const memberDuesStatus = pgView("member_dues_status", {
  userId: uuid("user_id"),
  name: text(),
  email: citext("email"),
  memberStatus: text("member_status"),
  orgId: uuid("org_id"),
  year: integer(),
  hasPaidBaseDues: boolean("has_paid_base_dues"),
  hasPaidRvDues: boolean("has_paid_rv_dues"),
  rvType: text("rv_type"),
  totalPaid: numeric("total_paid"),
  totalDonations: numeric("total_donations"),
  ownsRvShelter: boolean("owns_rv_shelter"),
  rvAmperage: integer("rv_amperage"),
  attendanceResponse: text("attendance_response"),
}).as(
  sql`SELECT p.id AS user_id, p.name, p.email, p.status AS member_status, p.org_id, cy.year, COALESCE(dp_agg.has_paid_base_dues, false) AS has_paid_base_dues, COALESCE(dp_agg.has_paid_rv_dues, false) AS has_paid_rv_dues, dp_agg.rv_type, COALESCE(dp_agg.total_paid, 0::numeric) AS total_paid, COALESCE(dp_agg.total_donations, 0::numeric) AS total_donations, COALESCE(s_agg.owns_rv_shelter, false) AS owns_rv_shelter, s_agg.rv_amperage, att.attendance_response FROM profiles p LEFT JOIN LATERAL ( SELECT c.year FROM camp_years c WHERE c.org_id = p.org_id AND c.status = 'active'::text ORDER BY c.year DESC LIMIT 1) cy ON true LEFT JOIN LATERAL ( SELECT bool_or(dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type])) AS has_paid_base_dues, bool_or(dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])) AS has_paid_rv_dues, (array_agg(dp.dues_type::text) FILTER (WHERE dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])))[1] AS rv_type, COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type, 'rv_30amp'::dues_type, 'rv_50amp'::dues_type])), 0::numeric) AS total_paid, COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'donation'::dues_type), 0::numeric) AS total_donations FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = p.org_id WHERE dp.user_id = p.id AND dp.org_id = p.org_id AND pay.payment_status = 'succeeded'::text AND pay.refunded_at IS NULL AND dp.refunded = false AND dp.year = cy.year) dp_agg ON true LEFT JOIN LATERAL ( SELECT count(*) > 0 AS owns_rv_shelter, (array_agg(s.rv_amperage))[1] AS rv_amperage FROM shelters s WHERE s.owner_user_id = p.id AND s.org_id = p.org_id AND (s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])) AND s.year = cy.year) s_agg ON true LEFT JOIN LATERAL ( SELECT mcy.attendance_response FROM member_camp_years mcy WHERE mcy.user_id = p.id AND mcy.org_id = p.org_id AND mcy.year = cy.year LIMIT 1) att ON true WHERE (p.status = ANY (ARRAY['approved'::text, 'active'::text])) OR (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text])) ORDER BY p.name`,
);

export const rvAmperageTotals = pgView("rv_amperage_totals", {
  orgId: uuid("org_id"),
  amperage: text(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  rvCount: bigint("rv_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalLengthFt: bigint("total_length_ft", { mode: "number" }),
}).as(
  sql`SELECT s.org_id, COALESCE(s.rv_amperage::text, 'Unknown'::text) AS amperage, count(*) AS rv_count, COALESCE(sum(s.rv_length_ft), 0::bigint) AS total_length_ft FROM shelters s JOIN camp_years active_cy ON active_cy.org_id = s.org_id AND active_cy.status = 'active'::text AND s.year = active_cy.year WHERE s.shelter_type = 'rv'::text GROUP BY s.org_id, s.rv_amperage ORDER BY s.org_id, s.rv_amperage`,
);

export const shelterTypeDistribution = pgView("shelter_type_distribution", {
  orgId: uuid("org_id"),
  shelterType: text("shelter_type"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  shelterCount: bigint("shelter_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalCapacity: bigint("total_capacity", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  currentOccupants: bigint("current_occupants", { mode: "number" }),
}).as(
  sql`SELECT s.org_id, s.shelter_type, count(*) AS shelter_count, COALESCE(sum(s.max_occupants), 0::bigint) AS total_capacity, count(DISTINCT sa.user_id) AS current_occupants FROM shelters s JOIN camp_years active_cy ON active_cy.org_id = s.org_id AND active_cy.status = 'active'::text AND s.year = active_cy.year LEFT JOIN shelter_assignments sa ON s.id = sa.shelter_id AND sa.org_id = s.org_id GROUP BY s.org_id, s.shelter_type ORDER BY s.org_id, (count(*)) DESC`,
);

export const dailyHeadcount = pgView("daily_headcount", {
  orgId: uuid("org_id"),
  dateValue: date("date_value"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalPresent: bigint("total_present", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  vegans: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  vegetarians: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  glutenFree: bigint("gluten_free", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  dairyFree: bigint("dairy_free", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  nutAllergies: bigint("nut_allergies", { mode: "number" }),
}).as(
  sql`SELECT p.org_id, d.date_value, count(DISTINCT p.id) AS total_present, count(DISTINCT CASE WHEN 'vegan'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegans, count(DISTINCT CASE WHEN 'vegetarian'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegetarians, count(DISTINCT CASE WHEN 'gluten-free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS gluten_free, count(DISTINCT CASE WHEN 'dairy-free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS dairy_free, count(DISTINCT CASE WHEN 'nut-allergy'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS nut_allergies FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year CROSS JOIN LATERAL org_event_bounds(p.org_id, active_cy.year) eb CROSS JOIN LATERAL ( SELECT generate_series((eb.event_start - 5)::timestamp, (eb.event_end + 7)::timestamp, '1 day'::interval)::date AS date_value) d WHERE is_camp_headcount_profile_role(p.role) AND (cy.arrival_date IS NULL OR cy.arrival_date <= d.date_value) AND (cy.departure_date IS NULL OR cy.departure_date >= d.date_value) GROUP BY p.org_id, d.date_value ORDER BY p.org_id, d.date_value`,
);

export const kitchenIngredientNeeds = pgView("kitchen_ingredient_needs", {
  menuItem: text("menu_item"),
  mealType: text("meal_type"),
  date: date(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  headcount: bigint({ mode: "number" }),
  perCapitaQuantity: numeric("per_capita_quantity", { precision: 8, scale: 3 }),
  quantityNeeded: numeric("quantity_needed"),
  description: text(),
}).as(
  sql`SELECT m.name AS menu_item, m.meal_type, m.date, h.total_present AS headcount, m.per_capita_quantity, ceiling(h.total_present::numeric * COALESCE(m.per_capita_quantity, 1::numeric)) AS quantity_needed, m.description FROM menu_items m LEFT JOIN daily_headcount h ON h.date_value = m.date AND h.org_id = m.org_id WHERE m.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY m.date, m.meal_type`,
);

export const kitchenAllergyAlerts = pgView("kitchen_allergy_alerts", {
  orgId: uuid("org_id"),
  date: date(),
  year: numeric(),
  dietaryRestrictions: text("dietary_restrictions"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  epipenCount: bigint("epipen_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalWithRestrictions: bigint("total_with_restrictions", { mode: "number" }),
}).as(
  sql`SELECT p.org_id, cy.arrival_date AS date, EXTRACT(year FROM cy.arrival_date) AS year, array_agg(DISTINCT restriction.restriction) FILTER (WHERE restriction.restriction IS NOT NULL) AS dietary_restrictions, count(DISTINCT p.id) FILTER (WHERE p.has_epipen = true) AS epipen_count, count(DISTINCT p.id) AS total_with_restrictions FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id AND cy.year::numeric = EXTRACT(year FROM CURRENT_DATE) CROSS JOIN LATERAL unnest(p.dietary_restrictions) restriction(restriction) WHERE cy.arrival_date IS NOT NULL AND p.dietary_restrictions IS NOT NULL AND array_length(p.dietary_restrictions, 1) > 0 GROUP BY p.org_id, cy.arrival_date, (EXTRACT(year FROM cy.arrival_date))`,
);

export const buildWeekHeadcount = pgView("build_week_headcount", {
  orgId: uuid("org_id"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  sapCount: bigint("sap_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  confirmedBuildWeek: bigint("confirmed_build_week", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  hasBuildArrival: bigint("has_build_arrival", { mode: "number" }),
}).as(
  sql`SELECT cy.org_id, count(DISTINCT p.id) AS sap_count, count(DISTINCT CASE WHEN cy.is_build_week = true THEN p.id ELSE NULL::uuid END) AS confirmed_build_week, count(DISTINCT CASE WHEN cy.build_arrival_date IS NOT NULL THEN p.id ELSE NULL::uuid END) AS has_build_arrival FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = cy.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year CROSS JOIN LATERAL org_event_bounds(cy.org_id, active_cy.year) eb WHERE is_camp_headcount_profile_role(p.role) AND (cy.is_build_week = true OR cy.arrival_date < eb.event_start) GROUP BY cy.org_id ORDER BY cy.org_id`,
);

export const strikeCrewHeadcount = pgView("strike_crew_headcount", {
  orgId: uuid("org_id"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  strikeCrewCount: bigint("strike_crew_count", { mode: "number" }),
}).as(
  sql`SELECT cy.org_id, count(DISTINCT p.id) AS strike_crew_count FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = cy.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year CROSS JOIN LATERAL org_event_bounds(cy.org_id, active_cy.year) eb WHERE is_camp_headcount_profile_role(p.role) AND (cy.is_strike = true OR cy.departure_date > eb.event_end) GROUP BY cy.org_id ORDER BY cy.org_id`,
);

export const tshirtSizeTotals = pgView("tshirt_size_totals", {
  orgId: uuid("org_id"),
  size: text(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  count: bigint({ mode: "number" }),
}).as(
  sql`SELECT org_id, size_label AS size, count(*) AS count FROM (SELECT cy.org_id, COALESCE(p.tshirt_size, 'Not specified'::text) AS size_label FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = cy.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year WHERE is_camp_headcount_profile_role(p.role)) sized GROUP BY org_id, size_label ORDER BY org_id, (min(CASE size_label WHEN 'XS'::text THEN 1 WHEN 'S'::text THEN 2 WHEN 'M'::text THEN 3 WHEN 'L'::text THEN 4 WHEN 'XL'::text THEN 5 WHEN '2XL'::text THEN 6 WHEN '3XL'::text THEN 7 ELSE 8 END))`,
);

export const shelterOccupancy = pgView("shelter_occupancy", {
  orgId: uuid("org_id"),
  shelterId: uuid("shelter_id"),
  shelterName: text("shelter_name"),
  shelterType: text("shelter_type"),
  rvAmperage: integer("rv_amperage"),
  maxOccupants: integer("max_occupants"),
  ownerName: text("owner_name"),
  ownerId: uuid("owner_id"),
  members: text(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  occupantCount: bigint("occupant_count", { mode: "number" }),
}).as(
  sql`SELECT s.org_id, s.id AS shelter_id, s.name AS shelter_name, s.shelter_type, s.rv_amperage, s.max_occupants, owner.name AS owner_name, owner.id AS owner_id, array_agg(DISTINCT member.name ORDER BY member.name) FILTER (WHERE member.name IS NOT NULL) AS members, count(DISTINCT sa.user_id) AS occupant_count FROM shelters s JOIN camp_years active_cy ON active_cy.org_id = s.org_id AND active_cy.status = 'active'::text AND s.year = active_cy.year LEFT JOIN profiles owner ON owner.id = s.owner_user_id AND owner.org_id = s.org_id LEFT JOIN shelter_assignments sa ON sa.shelter_id = s.id AND sa.org_id = s.org_id LEFT JOIN profiles member ON member.id = sa.user_id AND member.org_id = s.org_id GROUP BY s.org_id, s.id, s.name, s.shelter_type, s.rv_amperage, s.max_occupants, owner.name, owner.id ORDER BY s.org_id, s.name`,
);

// PLA-836 (migration 207a): source→target id map for the migration execute engine — re-run
// idempotency + cross-run FK resolution. Hand-added; a future `db:pull` will regenerate it.
export const migrationIdMap = pgTable(
  "migration_id_map",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    sourceTable: text("source_table").notNull(),
    sourceUuid: text("source_uuid").notNull(),
    targetId: uuid("target_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("migration_id_map_org_source_table_idx").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.sourceTable.asc().nullsLast().op("text_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "migration_id_map_org_id_fkey",
    }).onDelete("cascade"),
    unique("migration_id_map_org_source_unique").on(table.orgId, table.sourceTable, table.sourceUuid),
  ],
);

// ─── Burning Man public reference data (PLA-989 / ADR-063) ───────────────────
// Global, NOT tenant-scoped: no org_id. Mirrors the Burning Man Public API so MCP and
// the portal can serve from Postgres instead of a per-request live fetch.

export const bmCamps = pgTable(
  "bm_camps",
  {
    uid: text().notNull(),
    year: integer().notNull(),
    name: text().notNull(),
    description: text(),
    hometown: text(),
    landmark: text(),
    url: text(),
    contactEmail: text("contact_email"),
    acceptingCampers: boolean("accepting_campers").default(false).notNull(),
    location: jsonb(),
    locationString: text("location_string"),
    images: jsonb(),
    claimedByOrgId: uuid("claimed_by_org_id"),
    syncedAt: timestamp("synced_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_bm_camps_accepting")
      .using("btree", table.year.asc().nullsLast().op("int4_ops"))
      .where(sql`accepting_campers`),
    index("idx_bm_camps_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.claimedByOrgId],
      foreignColumns: [organizations.id],
      name: "bm_camps_claimed_by_org_id_fkey",
    }).onDelete("set null"),
    primaryKey({ columns: [table.uid, table.year], name: "bm_camps_pkey" }),
    pgPolicy("bm_camps_select", { as: "permissive", for: "select", to: ["public"], using: sql`true` }),
  ],
);

export const bmArt = pgTable(
  "bm_art",
  {
    uid: text().notNull(),
    year: integer().notNull(),
    name: text().notNull(),
    artist: text(),
    description: text(),
    hometown: text(),
    category: text(),
    program: text(),
    url: text(),
    contactEmail: text("contact_email"),
    donationLink: text("donation_link"),
    location: jsonb(),
    locationString: text("location_string"),
    images: jsonb(),
    guidedTours: boolean("guided_tours").default(false).notNull(),
    selfGuidedTourMap: boolean("self_guided_tour_map").default(false).notNull(),
    needsVolunteers: boolean("needs_volunteers").default(false).notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_bm_art_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    primaryKey({ columns: [table.uid, table.year], name: "bm_art_pkey" }),
    pgPolicy("bm_art_select", { as: "permissive", for: "select", to: ["public"], using: sql`true` }),
  ],
);

export const bmEvents = pgTable(
  "bm_events",
  {
    uid: text().notNull(),
    year: integer().notNull(),
    eventId: integer("event_id"),
    title: text().notNull(),
    slug: text(),
    description: text(),
    printDescription: text("print_description"),
    eventType: jsonb("event_type"),
    occurrenceSet: jsonb("occurrence_set").default([]).notNull(),
    allDay: boolean("all_day").default(false).notNull(),
    checkLocation: boolean("check_location").default(false).notNull(),
    otherLocation: text("other_location"),
    url: text(),
    contact: text(),
    hostedByCampUid: text("hosted_by_camp_uid"),
    locatedAtArtUid: text("located_at_art_uid"),
    syncedAt: timestamp("synced_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_bm_events_art").using(
      "btree",
      table.locatedAtArtUid.asc().nullsLast().op("text_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    index("idx_bm_events_camp").using(
      "btree",
      table.hostedByCampUid.asc().nullsLast().op("text_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    index("idx_bm_events_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    primaryKey({ columns: [table.uid, table.year], name: "bm_events_pkey" }),
    pgPolicy("bm_events_select", { as: "permissive", for: "select", to: ["public"], using: sql`true` }),
  ],
);

export const bmSyncRuns = pgTable(
  "bm_sync_runs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    resource: text().notNull(),
    year: integer().notNull(),
    status: text().default("running").notNull(),
    rowsUpserted: integer("rows_upserted"),
    httpStatus: integer("http_status"),
    error: text(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    index("idx_bm_sync_runs_latest").using(
      "btree",
      table.resource.asc().nullsLast().op("text_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
      table.startedAt.desc().nullsFirst().op("timestamptz_ops"),
    ),
    check("bm_sync_runs_resource_check", sql`resource = ANY (ARRAY['camp'::text, 'art'::text, 'event'::text])`),
    check("bm_sync_runs_status_check", sql`status = ANY (ARRAY['running'::text, 'success'::text, 'failed'::text])`),
  ],
);
