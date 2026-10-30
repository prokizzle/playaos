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
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { events } from "./events";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Applications domain tables — prefer `@playa-os/db/schema/applications` when you
 * only need applications / audit / notes / scores / messages. See ADR-064.
 *
 * Interview satellites (`interviewBookingTokens`, `interviewBookings`, plus
 * `bookingLinks` / `interviewers` / availability) stay in schema.ts for a
 * follow-up slice. `documentSignatures` can move once this domain lands.
 */

export const applications = pgTable(
  "applications",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    eventId: uuid("event_id"),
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
    // PLA-343: application inbox composite (org + year + status + recency). No .op().
    index("idx_applications_org_year_status_created").using(
      "btree",
      table.orgId.asc().nullsLast(),
      table.year.asc().nullsLast(),
      table.status.asc().nullsLast(),
      table.createdAt.desc().nullsFirst(),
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
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "applications_event_same_org_fkey",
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
    uniqueIndex("applications_user_year_legacy_key").on(table.year, table.userId).where(sql`${table.eventId} IS NULL`),
    uniqueIndex("applications_org_event_user_key")
      .on(table.orgId, table.eventId, table.userId)
      .where(sql`${table.eventId} IS NOT NULL`),
    unique("applications_org_id_id_key").on(table.orgId, table.id),
    unique("applications_org_event_id_key").on(table.orgId, table.eventId, table.id),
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

/** Opaque public-create receipts; server-only, never a browser application projection. */
export const publicApplicationSubmissionReceipts = pgTable(
  "public_application_submission_receipts",
  {
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id"),
    submissionKey: uuid("submission_key").notNull(),
    applicationId: uuid("application_id").notNull(),
    acceptedYear: integer("accepted_year").notNull(),
    payloadHash: text("payload_hash").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.submissionKey] }),
    unique("public_application_submission_receipts_application_id_key").on(table.applicationId),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "public_application_submission_receipts_org_id_fkey",
    }),
    foreignKey({
      columns: [table.applicationId],
      foreignColumns: [applications.id],
      name: "public_application_submission_receipts_application_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "public_application_submission_receipts_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.applicationId],
      foreignColumns: [applications.orgId, applications.eventId, applications.id],
      name: "public_application_submission_receipts_application_event_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.applicationId],
      foreignColumns: [applications.orgId, applications.id],
      name: "public_app_submission_application_org_fkey",
    }).onDelete("cascade"),
  ],
).enableRLS();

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
      columns: [table.orgId, table.applicationId],
      foreignColumns: [applications.orgId, applications.id],
      name: "application_audit_logs_application_same_org_fkey",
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
      columns: [table.orgId, table.applicationId],
      foreignColumns: [applications.orgId, applications.id],
      name: "application_notes_application_same_org_fkey",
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
      columns: [table.orgId, table.applicationId],
      foreignColumns: [applications.orgId, applications.id],
      name: "application_scores_application_same_org_fkey",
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
      columns: [table.orgId, table.applicationId],
      foreignColumns: [applications.orgId, applications.id],
      name: "application_messages_application_same_org_fkey",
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

/** Service-only receipts committed outside the locked application transaction. */
export const applicationWorkflowDeliveries = pgTable(
  "application_workflow_deliveries",
  {
    operationKey: text("operation_key").primaryKey(),
    orgId: uuid("org_id").notNull(),
    applicationId: uuid("application_id").notNull(),
    status: text("status").notNull(),
    providerMessageId: text("provider_message_id"),
    interviewerId: uuid("interviewer_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("application_workflow_deliveries_org_id_idx").on(table.orgId),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "application_workflow_deliveries_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.applicationId],
      foreignColumns: [applications.orgId, applications.id],
      name: "application_workflow_deliveries_application_same_org_fkey",
    }).onDelete("cascade"),
    check("application_workflow_deliveries_status_check", sql`${table.status} IN ('pending', 'accepted', 'uncertain')`),
  ],
).enableRLS();
