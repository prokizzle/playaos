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

import { events } from "./events";
import { organizations } from "./organizations";
import { feeTiers } from "./payments";

/**
 * Webhooks/integrations domain — prefer `@playa-os/db/schema/webhooks-integrations`.
 * See ADR-064.
 */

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
      sql`provider = ANY (ARRAY['givebutter'::text, 'calcom'::text, 'resend'::text, 'ses'::text, 'documenso'::text, 'stripe'::text])`,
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

export const givebutterWidgets = pgTable(
  "givebutter_widgets",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    eventId: uuid("event_id"),
    category: text().notNull(),
    tierKey: text("tier_key").default("default").notNull(),
    widgetId: text("widget_id").notNull(),
    label: text(),
    isActive: boolean("is_active").default(true).notNull(),
    year: integer(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_givebutter_widgets_lookup")
      .using(
        "btree",
        // No explicit opclasses: the live index uses defaults (category/tier_key
        // are text — drizzle-kit pull mislabels them int4_ops, which is invalid
        // for text and would fail if this schema ever generated the DDL).
        table.category.asc().nullsLast(),
        table.tierKey.asc().nullsLast(),
        table.year.asc().nullsLast(),
      )
      .where(sql`(is_active = true)`),
    index("idx_givebutter_widgets_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "givebutter_widgets_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "givebutter_widgets_event_same_org_fkey",
    }),
    uniqueIndex("givebutter_widgets_legacy_category_tier_year_key")
      .on(table.orgId, table.category, table.tierKey, table.year)
      .where(sql`${table.eventId} IS NULL`),
    uniqueIndex("givebutter_widgets_event_category_tier_key")
      .on(table.orgId, table.eventId, table.category, table.tierKey)
      .where(sql`${table.eventId} IS NOT NULL`),
    check(
      "givebutter_widgets_event_or_legacy_year_check",
      sql`${table.eventId} IS NOT NULL OR ${table.year} IS NOT NULL`,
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
    itemId: text("item_id"),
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

/**
 * Imported / seen Givebutter webhook activity ids (PLA-718). Used only for
 * de-duplication by the PLA-1213 import job — payloads for replay live in webhook_logs.
 */
export const givebutterWebhookActivities = pgTable(
  "givebutter_webhook_activities",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    activityId: text("activity_id").notNull(),
    eventType: text("event_type").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true, mode: "string" }),
    status: text().default("pending").notNull(),
  },
  (table) => [
    index("idx_givebutter_webhook_activities_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "givebutter_webhook_activities_org_id_fkey",
    }).onDelete("cascade"),
    unique("givebutter_webhook_activities_org_id_activity_id_key").on(table.orgId, table.activityId),
    pgPolicy("givebutter_webhook_activities_read_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

/** Per-camp page cursor for failed-activity import (PLA-1213) — never restart mid-backlog at page 1. */
export const givebutterWebhookActivityCursors = pgTable(
  "givebutter_webhook_activity_cursors",
  {
    orgId: uuid("org_id").primaryKey().notNull(),
    webhookId: text("webhook_id").default("").notNull(),
    nextPage: integer("next_page").default(1).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "givebutter_webhook_activity_cursors_org_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("givebutter_webhook_activity_cursors_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("givebutter_webhook_activity_cursors_next_page_check", sql`next_page >= 1`),
  ],
);

/**
 * Once-only markers for Givebutter reconciliation alerts / refund claims (PLA-1212), and the
 * payment attribution markers an admin works through (playa-0i3qp.11.69).
 */
export const transactionReconciliationSkipped = pgTable(
  "transaction_reconciliation_skipped",
  {
    orgId: uuid("org_id").notNull(),
    markerKey: text("marker_key").notNull(),
    reason: text().notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    alertSent: boolean("alert_sent").default(false).notNull(),
    // playa-0i3qp.11.69: an open marker has no resolved_at; see 20261110200000.
    resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: "string" }),
    resolution: text(),
    resolvedReason: text("resolved_reason"),
    resolvedByProfileId: uuid("resolved_by_profile_id"),
    resolutionNote: text("resolution_note"),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.markerKey], name: "transaction_reconciliation_skipped_pkey" }),
    check(
      "transaction_reconciliation_skipped_resolution_check",
      sql`(resolved_at IS NULL AND resolution IS NULL) OR (resolved_at IS NOT NULL AND resolution IS NOT NULL AND resolution IN ('dismissed', 'auto_resolved'))`,
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "transaction_reconciliation_skipped_org_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("transaction_reconciliation_skipped_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);
