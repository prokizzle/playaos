import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { globalAccounts } from "./listings";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * OAuth/security domain tables — prefer `@playa-os/db/schema/oauth-security`.
 * See ADR-064.
 */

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
      .using("btree", table.code.asc().nullsLast(), table.expiresAt.asc().nullsLast())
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
      table.orgId.asc().nullsLast().op("uuid_ops"),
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
      table.clientId.asc().nullsLast().op("text_ops"),
      table.expiresAt.asc().nullsLast().op("timestamptz_ops"),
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

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    keyHash: text("key_hash").notNull(),
    name: text().notNull(),
    scopes: text().array().notNull().default(sql`ARRAY[]::text[]`),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: "string" }),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    createdByUserId: uuid("created_by_user_id"),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
    // Per-key abuse limit, requests per 1-minute window. NULL = the default
    // (DEFAULT_KEY_REQUESTS_PER_MINUTE in rate-limits.ts). ADR-136.
    rateLimitPerMinute: integer("rate_limit_per_minute"),
  },
  (table) => [
    check("api_keys_rate_limit_per_minute_range", sql`${table.rateLimitPerMinute} BETWEEN 1 AND 10000`),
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
    // Predicates mirror 20260525090000_rls_policies_use_supabase_user_id.sql. The
    // pull dropped them, which left the declaration describing unconditional
    // policies — generating a migration from that would strip the real guards.
    pgPolicy("api_keys_insert", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`(org_id = public.current_org_id() AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.supabase_user_id = public.current_supabase_user_id() AND p.org_id = api_keys.org_id AND p.role = 'super_admin'))`,
    }),
    pgPolicy("api_keys_select", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = public.current_org_id() AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.supabase_user_id = public.current_supabase_user_id() AND p.org_id = api_keys.org_id AND p.role = 'super_admin'))`,
    }),
  ],
);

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

/**
 * Per-API-key request counters in fixed 1-minute windows (ADR-136). Written only
 * by checkRateLimit (rate-limits.ts) through dbAdmin; RLS on with no policy.
 * Purged every minute by the `cron-api-key-rate-limits-cleanup` pg_cron job.
 */
export const apiKeyRateLimits = pgTable(
  "api_key_rate_limits",
  {
    keyId: uuid("key_id").notNull(),
    bucket: text("bucket").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true, mode: "string" }).notNull(),
    requestCount: integer("request_count").default(1).notNull(),
  },
  (table) => [
    index("idx_api_key_rate_limits_window_start").using("btree", table.windowStart),
    check("api_key_rate_limits_bucket_length", sql`char_length(${table.bucket}) BETWEEN 1 AND 64`),
    foreignKey({
      columns: [table.keyId],
      foreignColumns: [apiKeys.id],
      name: "api_key_rate_limits_key_id_fkey",
    }).onDelete("cascade"),
    primaryKey({ columns: [table.keyId, table.bucket, table.windowStart], name: "api_key_rate_limits_pkey" }),
  ],
);

/** Retired per-org counters, unused since ADR-136. Dropped in the next PR. */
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
