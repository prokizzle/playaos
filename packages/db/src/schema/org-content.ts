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
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Org content and leftover domain tables — prefer `@playa-os/db/schema/org-content`.
 * See ADR-064.
 */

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
      // No opclasses: the pull put text_ops on org_id, which is a uuid column and
      // cannot use it. Prod is btree (org_id, role) with the type defaults.
      table.orgId.asc().nullsLast(),
      table.role.asc().nullsLast(),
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
      // Same pull artifact: text_ops on the uuid org_id column.
      table.orgId.asc().nullsLast(),
      table.key.asc().nullsLast(),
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

export const orgConfigs = pgTable(
  "org_configs",
  {
    orgId: uuid("org_id").primaryKey().notNull(),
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

export const campServices = pgTable(
  "camp_services",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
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
  },
  (table) => [
    index("idx_camp_services_org").using("btree", table.orgId.asc().nullsLast()),
    unique("camp_services_org_id_slug_key").on(table.orgId, table.slug),
    unique("camp_services_org_id_id_key").on(table.orgId, table.id),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "camp_services_org_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("camp_services_select_org", {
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
    // USING (org_id IS NULL) per 20260506082919_add_page_blocks.sql — this policy
    // exposes only the global (org-less) blocks. Without the predicate the
    // declaration reads as public SELECT over every org's page blocks.
    pgPolicy("page_blocks_read_global", {
      as: "permissive",
      for: "select",
      to: ["public"],
      using: sql`(org_id IS NULL)`,
    }),
    check(
      "page_blocks_global_or_scoped",
      sql`((org_id IS NULL) AND (page_id !~ '/'::text) AND (length(page_id) > 0)) OR ((org_id IS NOT NULL) AND (page_id ~~ ((org_id)::text || '/%'::text)) AND (length(page_id) > (length((org_id)::text) + 1)))`,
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
    // Predicates mirror 20260514032445_back_port_rls_policies_to_helpers.sql. The
    // pull dropped them, leaving these declared as unconditional — generating a
    // migration from that would strip the real guards (cf. api_keys in #1697).
    pgPolicy("app_config_update", {
      as: "permissive",
      for: "update",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = app_config.org_id) AND (p.role = 'super_admin'::text)))))`,
    }),
    pgPolicy("app_config_select", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND current_is_org_admin(org_id))`,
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
    // Both mirror 20260722000000_pla926_drop_legacy_clerk_columns.sql, which moved
    // these off the dead Clerk predicate onto current_org_id()/current_supabase_user_id()
    // and scoped them to `authenticated`. The pull kept the pre-PLA-926 shape for the
    // insert policy and dropped the select predicate entirely.
    pgPolicy("Admins can insert merge logs", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`(org_id = current_org_id() AND EXISTS (SELECT 1 FROM profiles p WHERE p.supabase_user_id = current_supabase_user_id() AND p.org_id = account_merge_logs.org_id AND p.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))`,
    }),
    pgPolicy("Admins can read merge logs", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id() AND EXISTS (SELECT 1 FROM profiles p WHERE p.supabase_user_id = current_supabase_user_id() AND p.org_id = account_merge_logs.org_id AND p.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))`,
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
      to: ["authenticated"],
      using: sql`(org_id = current_org_id() AND EXISTS (SELECT 1 FROM profiles p WHERE p.supabase_user_id = current_supabase_user_id() AND p.org_id = dismissed_duplicates.org_id AND p.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))`,
    }),
    // Both mirror 20260722000000_pla926_drop_legacy_clerk_columns.sql; the pull
    // dropped their predicates and left them scoped to `public`.
    pgPolicy("Admins can insert dismissed duplicates", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`(org_id = current_org_id() AND EXISTS (SELECT 1 FROM profiles p WHERE p.supabase_user_id = current_supabase_user_id() AND p.org_id = dismissed_duplicates.org_id AND p.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))`,
    }),
    pgPolicy("Admins can delete dismissed duplicates", {
      as: "permissive",
      for: "delete",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id() AND EXISTS (SELECT 1 FROM profiles p WHERE p.supabase_user_id = current_supabase_user_id() AND p.org_id = dismissed_duplicates.org_id AND p.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))`,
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
    // RLS is enabled on the table; it is intentionally policy-less (see the audit's
    // DENY_ALL_TABLES) and read/written only by dbAdmin. `.enableRLS()` keeps the
    // Drizzle schema honest now that the pulled pgPolicy is gone.
  ],
).enableRLS();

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
      table.profileId.asc().nullsLast().op("uuid_ops"),
      table.createdAt.desc().nullsFirst().op("timestamptz_ops"),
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

export const adminGoogleTokens = pgTable(
  "admin_google_tokens",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    accessToken: text("access_token").notNull(),
    refreshToken: text("refresh_token").notNull(),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true, mode: "string" }).notNull(),
    grantedScopes: text("granted_scopes").array().notNull().default(sql`ARRAY[]::text[]`),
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
    grantedScopes: text("granted_scopes").array().notNull().default(sql`ARRAY[]::text[]`),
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
