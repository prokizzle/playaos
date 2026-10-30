import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { taskPhase, taskPriority, taskStatus, taskTeam } from "./enums";
import { eventParticipations } from "./event-participation";
import { events } from "./events";
import { campServices } from "./org-content";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Tasks domain tables — prefer `@playa-os/db/schema/tasks`.
 * See ADR-064.
 */

export const tasks = pgTable(
  "tasks",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    title: text().notNull(),
    description: text(),
    phase: taskPhase().default("build_week").notNull(),
    priority: taskPriority().default("medium").notNull(),
    status: taskStatus().default("open").notNull(),
    team: taskTeam().default("general").notNull(),
    estimatedDurationHours: numeric("estimated_duration_hours", { precision: 4, scale: 1 }),
    dueDate: date("due_date"),
    startDate: date("start_date"),
    assigneeId: uuid("assignee_id"),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
    completedBy: uuid("completed_by"),
    dependencies: uuid().array(),
    notes: text(),
    year: integer(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    minPeopleRequired: integer("min_people_required").default(1),
    isSafetyCritical: boolean("is_safety_critical").default(false),
    needsFollowup: boolean("needs_followup").default(false).notNull(),
    resolution: text(),
    sortOrder: integer("sort_order").default(0),
    parentTaskId: uuid("parent_task_id"),
    orgId: uuid("org_id").notNull(),
    serviceId: uuid("service_id"),
    eventId: uuid("event_id"),
  },
  (table) => [
    index("idx_tasks_assignee").using("btree", table.assigneeId.asc().nullsLast().op("uuid_ops")),
    index("idx_tasks_completed_by").using("btree", table.completedBy.asc().nullsLast().op("uuid_ops")),
    index("idx_tasks_due_date").using("btree", table.dueDate.asc().nullsLast().op("date_ops")),
    index("idx_tasks_min_people")
      .using("btree", table.minPeopleRequired.asc().nullsLast().op("int4_ops"))
      .where(sql`(min_people_required > 1)`),
    index("idx_tasks_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("tasks_org_event_status_idx").on(table.orgId, table.eventId, table.status),
    index("idx_tasks_parent").using("btree", table.parentTaskId.asc().nullsLast().op("uuid_ops")),
    index("idx_tasks_phase").using("btree", table.phase.asc().nullsLast().op("enum_ops")),
    index("idx_tasks_status").using("btree", table.status.asc().nullsLast().op("enum_ops")),
    index("idx_tasks_team").using("btree", table.team.asc().nullsLast().op("enum_ops")),
    index("idx_tasks_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "tasks_event_same_org_fkey",
    }),
    unique("tasks_org_id_id_key").on(table.orgId, table.id),
    unique("tasks_org_event_id_key").on(table.orgId, table.eventId, table.id),
    foreignKey({
      columns: [table.orgId, table.assigneeId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "tasks_assignee_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.assigneeId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "tasks_assignee_participant_same_event_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.completedBy],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "tasks_completed_by_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "tasks_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.serviceId],
      foreignColumns: [campServices.orgId, campServices.id],
      name: "tasks_org_id_service_id_fkey",
      // SQL: ON DELETE SET NULL (service_id) — Drizzle cannot name the column list.
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId, table.parentTaskId],
      foreignColumns: [table.orgId, table.id],
      name: "tasks_parent_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId, table.parentTaskId],
      foreignColumns: [table.orgId, table.eventId, table.id],
      name: "tasks_parent_same_event_fkey",
    })
      .onUpdate("cascade")
      .onDelete("cascade"),
    pgPolicy("tasks_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("tasks_no_self_parent", sql`(parent_task_id IS NULL) OR (parent_task_id <> id)`),
    check("tasks_legacy_year_required", sql`event_id IS NOT NULL OR year IS NOT NULL`),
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
    eventId: uuid("event_id"),
  },
  (table) => [
    index("idx_task_comments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_task_comments_task").using("btree", table.taskId.asc().nullsLast().op("uuid_ops")),
    index("task_comments_org_event_idx").on(table.orgId, table.eventId, table.taskId),
    index("idx_task_comments_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "task_comments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "task_comments_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.taskId],
      foreignColumns: [tasks.orgId, tasks.eventId, tasks.id],
      name: "task_comments_task_same_event_fkey",
    })
      .onUpdate("cascade")
      .onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.taskId],
      foreignColumns: [tasks.orgId, tasks.id],
      name: "task_comments_task_same_org_fkey",
    })
      .onUpdate("cascade")
      .onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.userId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "task_comments_user_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.userId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "task_comments_participant_same_event_fkey",
    }),
    pgPolicy("task_comments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);
