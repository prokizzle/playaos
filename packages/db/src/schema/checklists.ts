import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { eventParticipations } from "./event-participation";
import { events } from "./events";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Checklists domain tables — prefer `@playa-os/db/schema/checklists`.
 * See ADR-064.
 */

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
    unique("checklist_categories_org_id_id_key").on(table.orgId, table.id),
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
    // must | nice | optional | na (PLA-1340). NULL is treated as 'nice' by the UI.
    priority: text(),
    firstTimerOnly: boolean("first_timer_only").default(false),
    sortOrder: integer("sort_order").default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_checklist_items_category").using("btree", table.categoryId.asc().nullsLast().op("uuid_ops")),
    index("idx_checklist_items_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    unique("checklist_items_org_id_id_key").on(table.orgId, table.id),
    foreignKey({
      columns: [table.orgId, table.categoryId],
      foreignColumns: [checklistCategories.orgId, checklistCategories.id],
      name: "checklist_items_category_same_org_fkey",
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

/** Event-owned snapshots of reusable organization checklist templates. */
export const eventRequirements = pgTable(
  "event_requirements",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id").notNull(),
    templateItemId: uuid("template_item_id"),
    title: text().notNull(),
    description: text(),
    required: boolean().default(true).notNull(),
    firstTimerOnly: boolean("first_timer_only").default(false).notNull(),
    completionMode: text("completion_mode").default("self_attest").notNull(),
    templateVersion: integer("template_version").default(1).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("event_requirements_org_event_id_key").on(table.orgId, table.eventId, table.id),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "event_requirements_event_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.templateItemId],
      foreignColumns: [checklistItems.orgId, checklistItems.id],
      name: "event_requirements_template_same_org_fkey",
    }),
    index("event_requirements_org_event_sort_idx").on(table.orgId, table.eventId, table.sortOrder),
    check("event_requirements_title_check", sql`length(btrim(title)) BETWEEN 1 AND 200`),
    check("event_requirements_completion_mode_check", sql`completion_mode IN ('self_attest', 'admin_confirm')`),
    check("event_requirements_template_version_check", sql`template_version > 0`),
    pgPolicy("event_requirements_select_participant_or_admin", {
      for: "select",
      to: ["authenticated"],
      using: sql`(
        public.current_is_org_admin(org_id)
        OR public.current_profile_can_read_event_requirements(org_id, event_id)
      )`,
    }),
  ],
).enableRLS();

/** Current acknowledgment for one requirement version and event participant. */
export const eventRequirementCompletions = pgTable(
  "event_requirement_completions",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id").notNull(),
    requirementId: uuid("requirement_id").notNull(),
    profileId: uuid("profile_id").notNull(),
    completedByProfileId: uuid("completed_by_profile_id"),
    requirementVersion: integer("requirement_version").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("event_requirement_completions_org_event_requirement_profile_key").on(
      table.orgId,
      table.eventId,
      table.requirementId,
      table.profileId,
    ),
    foreignKey({
      columns: [table.orgId, table.eventId, table.requirementId],
      foreignColumns: [eventRequirements.orgId, eventRequirements.eventId, eventRequirements.id],
      name: "event_requirement_completions_requirement_same_event_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId, table.profileId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "event_requirement_completions_participant_same_event_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.completedByProfileId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "event_requirement_completions_actor_same_org_fkey",
      // PostgreSQL column-scoped ON DELETE SET NULL is managed by migration.
    }),
    index("event_requirement_completions_org_event_profile_idx").on(table.orgId, table.eventId, table.profileId),
    check("event_requirement_completions_version_check", sql`requirement_version > 0`),
    pgPolicy("event_requirement_completions_select_self_or_admin", {
      for: "select",
      to: ["authenticated"],
      using: sql`(
        profile_id = ANY(public.current_profile_ids_in_org(org_id))
        OR public.current_is_org_admin(org_id)
      )`,
    }),
  ],
).enableRLS();

export const memberChecklistProgress = pgTable(
  "member_checklist_progress",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    itemId: uuid("item_id").notNull(),
    eventId: uuid("event_id"),
    completed: boolean().default(false),
    year: integer(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_member_checklist_progress_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("member_checklist_progress_org_event_user_idx").on(table.orgId, table.eventId, table.userId),
    index("idx_member_checklist_progress_user_year").using(
      "btree",
      // No opclasses: prod is `btree (user_id, year)` with defaults, matching
      // payments.ts and the sibling idx_member_custom_checklist_items_user_year
      // below. Declaring one column's default explicitly and not the other is
      // drizzle-kit pull noise and invites spurious diffs.
      table.userId.asc().nullsLast(),
      table.year.asc().nullsLast(),
    ),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "member_checklist_progress_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_checklist_progress_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.itemId],
      foreignColumns: [checklistItems.orgId, checklistItems.id],
      name: "member_checklist_progress_item_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.userId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "member_checklist_progress_user_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId, table.userId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "member_checklist_progress_participant_same_event_fkey",
    }).onDelete("cascade"),
    uniqueIndex("member_checklist_progress_legacy_key")
      .on(table.orgId, table.userId, table.itemId, table.year)
      .where(sql`event_id IS NULL`),
    uniqueIndex("member_checklist_progress_event_key")
      .on(table.orgId, table.eventId, table.userId, table.itemId)
      .where(sql`event_id IS NOT NULL`),
    check("member_checklist_progress_legacy_year_required", sql`event_id IS NOT NULL OR year IS NOT NULL`),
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
    eventId: uuid("event_id"),
    name: text().notNull(),
    completed: boolean().default(false),
    year: integer(),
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
    index("member_custom_checklist_items_org_event_user_idx").on(table.orgId, table.eventId, table.userId),
    index("idx_member_custom_checklist_items_user_year").using(
      "btree",
      table.userId.asc().nullsLast(),
      table.year.asc().nullsLast(),
    ),
    foreignKey({
      columns: [table.orgId, table.categoryId],
      foreignColumns: [checklistCategories.orgId, checklistCategories.id],
      name: "member_custom_checklist_items_category_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "member_custom_checklist_items_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_custom_checklist_items_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.userId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "member_custom_checklist_items_user_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId, table.userId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "member_custom_checklist_items_participant_same_event_fkey",
    }).onDelete("cascade"),
    uniqueIndex("member_custom_checklist_items_event_key")
      .on(table.orgId, table.eventId, table.userId, table.categoryId, table.name)
      .where(sql`event_id IS NOT NULL`),
    check("member_custom_checklist_items_legacy_year_required", sql`event_id IS NOT NULL OR year IS NOT NULL`),
    pgPolicy("member_custom_checklist_items_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);
