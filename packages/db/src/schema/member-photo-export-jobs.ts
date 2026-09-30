import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Admin-requested member-photo ZIP exports (PLA-1217).
 * Hand-maintained domain module (ADR-064).
 */

export const memberPhotoExportJobs = pgTable(
  "member_photo_export_jobs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    requestedByProfileId: uuid("requested_by_profile_id"),
    status: text().default("queued").notNull(),
    filters: jsonb().default({}).notNull(),
    profileIds: uuid("profile_ids").array().default(sql`'{}'::uuid[]`).notNull(),
    totalMembers: integer("total_members").default(0).notNull(),
    photosIncluded: integer("photos_included").default(0).notNull(),
    photosMissing: integer("photos_missing").default(0).notNull(),
    photosFailed: integer("photos_failed").default(0).notNull(),
    storagePath: text("storage_path"),
    fileName: text("file_name").notNull(),
    fileSizeBytes: bigint("file_size_bytes", { mode: "number" }),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_photo_export_jobs_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.requestedByProfileId],
      foreignColumns: [profiles.id],
      name: "member_photo_export_jobs_requested_by_profile_id_profiles_id_fk",
    }).onDelete("set null"),
    index("idx_member_photo_export_jobs_org_created").using(
      "btree",
      table.orgId.asc().nullsLast(),
      table.createdAt.desc().nullsLast(),
    ),
    check(
      "member_photo_export_jobs_status_check",
      sql`status = ANY (ARRAY['queued'::text, 'processing'::text, 'completed'::text, 'failed'::text])`,
    ),
    check(
      "member_photo_export_jobs_counts_check",
      sql`(total_members >= 0) AND (photos_included >= 0) AND (photos_missing >= 0) AND (photos_failed >= 0)`,
    ),
    pgPolicy("member_photo_export_jobs_select_admin", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id()) AND current_is_org_admin(org_id)`,
    }),
  ],
).enableRLS();
