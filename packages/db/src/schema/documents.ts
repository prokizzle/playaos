import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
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

import { applications } from "./applications";
import { eventParticipations } from "./event-participation";
import { events } from "./events";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Documents domain tables — prefer `@playa-os/db/schema/documents` when you only need documents / reminders / waiver templates / signatures.
 * See ADR-064.
 */

export const documents = pgTable(
  "documents",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    eventId: uuid("event_id"),
    name: text().notNull(),
    description: text(),
    filePath: text("file_path"),
    externalUrl: text("external_url"),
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
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "documents_event_same_org_fkey",
    }),
    unique("documents_org_id_id_key").on(table.orgId, table.id),
    unique("documents_org_event_id_key").on(table.orgId, table.eventId, table.id),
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
    check("documents_single_file_target", sql`file_path IS NULL OR external_url IS NULL`),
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
      columns: [table.orgId, table.documentId],
      foreignColumns: [documents.orgId, documents.id],
      name: "document_reminders_document_same_org_fkey",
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

export const documentSignatures = pgTable(
  "document_signatures",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    documentId: uuid("document_id").notNull(),
    signedAt: timestamp("signed_at", { withTimezone: true, mode: "string" }).defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    signedContent: jsonb("signed_content"),
    userId: uuid("user_id"),
    signedPdfPath: text("signed_pdf_path"),
    documensoDocumentId: text("documenso_document_id"),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id"),
    signatureImagePath: text("signature_image_path"),
    signatureType: text("signature_type").default("checkbox").notNull(),
    signerName: text("signer_name"),
    applicationId: uuid("application_id"),
    participationId: uuid("participation_id"),
  },
  (table) => [
    uniqueIndex("document_signatures_doc_application_uq")
      .using(
        "btree",
        table.documentId.asc().nullsLast().op("uuid_ops"),
        table.applicationId.asc().nullsLast().op("uuid_ops"),
      )
      .where(sql`(application_id IS NOT NULL)`),
    uniqueIndex("document_signatures_legacy_doc_user_uq")
      .using("btree", table.documentId.asc().nullsLast().op("uuid_ops"), table.userId.asc().nullsLast().op("uuid_ops"))
      .where(sql`(user_id IS NOT NULL AND event_id IS NULL)`),
    uniqueIndex("document_signatures_event_doc_user_uq")
      .using(
        "btree",
        table.orgId.asc().nullsLast(),
        table.eventId.asc().nullsLast(),
        table.documentId.asc().nullsLast(),
        table.userId.asc().nullsLast(),
      )
      .where(sql`(user_id IS NOT NULL AND event_id IS NOT NULL)`),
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
      columns: [table.orgId, table.documentId],
      foreignColumns: [documents.orgId, documents.id],
      name: "document_signatures_document_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.applicationId],
      foreignColumns: [applications.orgId, applications.id],
      name: "document_signatures_application_same_org_fkey",
    }).onDelete("cascade"),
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
    // A signature owned through an event participation (playa-0i3qp.11.106).
    foreignKey({
      columns: [table.orgId, table.eventId, table.participationId, table.userId],
      foreignColumns: [
        eventParticipations.orgId,
        eventParticipations.eventId,
        eventParticipations.id,
        eventParticipations.profileId,
      ],
      name: "document_signatures_participation_owner_fkey",
    }).onDelete("cascade"),
    uniqueIndex("document_signatures_participation_doc_uq")
      .using("btree", table.participationId.asc().nullsLast(), table.documentId.asc().nullsLast())
      .where(sql`(participation_id IS NOT NULL)`),
    check(
      "document_signatures_participation_owner_check",
      sql`(participation_id IS NULL) OR ((event_id IS NOT NULL) AND (user_id IS NOT NULL))`,
    ),
    check("document_signatures_single_owner_parent_check", sql`(application_id IS NULL) OR (participation_id IS NULL)`),
    check(
      "document_signatures_signature_type_check",
      sql`signature_type = ANY (ARRAY['checkbox'::text, 'drawn'::text, 'typed'::text])`,
    ),
  ],
);
