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
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { citext } from "./citext";
import { emailFailureClass, emailRetryStatus } from "./enums";
import { events } from "./events";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Email domain tables — prefer `@playa-os/db/schema/email`.
 * See ADR-064.
 */

export interface BroadcastPreparationData {
  html: string;
  text: string;
  from: string;
  replyTo?: string;
  name: string;
  segmentId?: string;
  providerBroadcastId?: string;
  sendStartedAt?: string;
}

export const emailBroadcasts = pgTable(
  "email_broadcasts",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    eventId: uuid("event_id"),
    subject: text().notNull(),
    body: text().notNull(),
    filterCriteria: jsonb("filter_criteria"),
    sentBy: uuid("sent_by"),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }),
    recipientCount: integer("recipient_count"),
    year: integer().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    bodyHtml: text("body_html"),
    preparationStatus: text("preparation_status"),
    preparationData: jsonb("preparation_data").$type<BroadcastPreparationData>(),
    preparationError: text("preparation_error"),
    filters: jsonb().default({}),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    check(
      "email_broadcasts_preparation_status_check",
      sql`${table.preparationStatus} IS NULL OR ${table.preparationStatus} IN ('queued','preparing','ready','send_pending','sent','failed','uncertain')`,
    ),
    check(
      "email_broadcasts_preparation_data_check",
      sql`${table.preparationData} IS NULL OR jsonb_typeof(${table.preparationData}) = 'object'`,
    ),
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
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "email_broadcasts_event_same_org_fkey",
    }),
    index("email_broadcasts_org_event_idx").on(table.orgId, table.eventId).where(sql`${table.eventId} IS NOT NULL`),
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

export const emailBroadcastRecipients = pgTable(
  "email_broadcast_recipients",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    broadcastId: uuid("broadcast_id").notNull(),
    userId: uuid("user_id").notNull(),
    email: citext("email").notNull(),
    preparedAt: timestamp("prepared_at", { withTimezone: true, mode: "string" }),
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
    providerMessageId: text("provider_message_id"),
    templateId: text("template_id"),
    templateVariables: jsonb("template_variables"),
    recipientEmail: text("recipient_email"),
    error: text("error"),
    retryCount: integer("retry_count").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_email_logs_broadcast").using("btree", table.broadcastId.asc().nullsLast().op("uuid_ops")),
    index("idx_email_logs_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_email_logs_sent_at").using("btree", table.sentAt.asc().nullsLast().op("timestamptz_ops")),
    uniqueIndex("idx_email_logs_ses_message_id")
      .using("btree", table.sesMessageId.asc().nullsLast().op("text_ops"))
      .where(sql`ses_message_id IS NOT NULL`),
    uniqueIndex("idx_email_logs_provider_message_id")
      .using("btree", table.providerMessageId.asc().nullsLast().op("text_ops"))
      .where(sql`provider_message_id IS NOT NULL`),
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
    pgPolicy("email_logs_select_admin", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id()) AND current_is_org_admin(org_id)`,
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
      // No opclasses: the pull put text_ops on org_id, which is a uuid column and
      // cannot use it. Prod is btree (org_id, template_key) with the type
      // defaults, so omitting them is the accurate declaration.
      table.orgId.asc().nullsLast(),
      table.templateKey.asc().nullsLast(),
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
    replyTo: text("reply_to"),
    html: text(),
    emailType: text("email_type"),
    orgId: uuid("org_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    /** Set while status is in_progress; finish/release match on it (not updated_at — moddatetime). */
    claimToken: uuid("claim_token"),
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
    pgPolicy("suppressed_addresses_select_admin", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND current_is_org_admin(org_id))`,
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
