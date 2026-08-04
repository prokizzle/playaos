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
  time,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { organizations } from "./organizations";

/**
 * Push/notification domain tables — prefer `@playa-os/db/schema/push`.
 * See ADR-064.
 */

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
      // No opclasses: the pull put text_ops on created_at, which is a timestamptz
      // and cannot use it. Prod is btree (status, created_at) with the type
      // defaults, so both come out.
      .using("btree", table.status.asc().nullsLast(), table.createdAt.asc().nullsLast())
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
