import { sql } from "drizzle-orm";
import {
  bigint,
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
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { eventParticipations } from "./event-participation";
import { events } from "./events";
import { campServices } from "./org-content";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Shift domain tables — prefer `@playa-os/db/schema/shifts` when you only
 * need shift types / slots / signups. See ADR-064.
 */

export const shiftTypes = pgTable(
  "shift_types",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    description: text(),
    durationHours: numeric("duration_hours", { precision: 4, scale: 2 }).default("3"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
    serviceId: uuid("service_id"),
  },
  (table) => [
    index("idx_shift_types_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shift_types_org_id_organizations_id_fk",
    }),
    unique("shift_types_org_id_id_key").on(table.orgId, table.id),
    foreignKey({
      columns: [table.orgId, table.serviceId],
      foreignColumns: [campServices.orgId, campServices.id],
      name: "shift_types_org_id_service_id_fkey",
      // SQL: ON DELETE SET NULL (service_id) — Drizzle cannot name the column list.
    }).onDelete("set null"),
    pgPolicy("shift_types_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const shifts = pgTable(
  "shifts",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    shiftTypeId: uuid("shift_type_id").notNull(),
    shiftDate: date("shift_date").notNull(),
    startTime: time("start_time"),
    endTime: time("end_time"),
    maxSlots: integer("max_slots").default(6),
    notes: text(),
    year: integer().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    isPublished: boolean("is_published").default(true),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id"),
    requiredWorkers: integer("required_workers").default(1).notNull(),
    /** PLA-346: sequence-backed integer for short hashid share links. */
    publicCode: bigint("public_code", { mode: "bigint" }),
  },
  (table) => [
    index("idx_shifts_date").using("btree", table.shiftDate.asc().nullsLast().op("date_ops")),
    uniqueIndex("idx_shifts_public_code").using("btree", table.publicCode.asc().nullsLast()),
    index("idx_shifts_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_shifts_published")
      .using("btree", table.isPublished.asc().nullsLast().op("bool_ops"))
      .where(sql`(is_published = true)`),
    index("idx_shifts_shift_type").using("btree", table.shiftTypeId.asc().nullsLast().op("uuid_ops")),
    index("idx_shifts_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    // PLA-343: season calendar composite. No .op().
    index("idx_shifts_org_year_date").using(
      "btree",
      table.orgId.asc().nullsLast(),
      table.year.asc().nullsLast(),
      table.shiftDate.asc().nullsLast(),
      table.startTime.asc().nullsLast(),
    ),
    unique("shifts_org_event_id_key").on(table.orgId, table.eventId, table.id),
    unique("shifts_org_id_id_key").on(table.orgId, table.id),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "shifts_event_same_org_fkey",
    }).onUpdate("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shifts_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.shiftTypeId],
      foreignColumns: [shiftTypes.orgId, shiftTypes.id],
      name: "shifts_type_same_org_fkey",
    }).onDelete("cascade"),
    pgPolicy("shifts_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    pgPolicy("shifts_select_admin", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`current_is_org_admin(org_id)`,
    }),
  ],
);

export const shiftSignups = pgTable(
  "shift_signups",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    shiftId: uuid("shift_id").notNull(),
    status: text().default("signed_up"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    waitlistedAt: timestamp("waitlisted_at", { withTimezone: true, mode: "string" }),
    canceledAt: timestamp("canceled_at", { withTimezone: true, mode: "string" }),
    userId: uuid("user_id").notNull(),
    signedUpByUserId: uuid("signed_up_by_user_id"),
    role: text().default("volunteer"),
    forceAssigned: boolean("force_assigned").default(false),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id"),
  },
  (table) => [
    index("idx_shift_signups_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_shift_signups_role").using("btree", table.role.asc().nullsLast().op("text_ops")),
    index("idx_shift_signups_shift").using("btree", table.shiftId.asc().nullsLast().op("uuid_ops")),
    index("idx_shift_signups_signed_up_by").using("btree", table.signedUpByUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_shift_signups_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    // PLA-343: member shift history composite. No .op().
    index("idx_shift_signups_org_user").using("btree", table.orgId.asc().nullsLast(), table.userId.asc().nullsLast()),
    unique("shift_signups_shift_user_unique").on(table.shiftId, table.userId),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "shift_signups_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.shiftId],
      foreignColumns: [shifts.orgId, shifts.id],
      name: "shift_signups_shift_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.signedUpByUserId],
      foreignColumns: [profiles.id],
      name: "shift_signups_signed_up_by_user_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId, table.signedUpByUserId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "shift_signups_actor_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.userId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "shift_signups_user_same_org_fkey",
    }).onDelete("cascade"),
    unique("shift_signups_shift_id_user_id_key").on(table.shiftId, table.userId),
    foreignKey({
      columns: [table.orgId, table.eventId, table.shiftId],
      foreignColumns: [shifts.orgId, shifts.eventId, shifts.id],
      name: "shift_signups_shift_same_event_fkey",
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId, table.userId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "shift_signups_participation_same_event_fkey",
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    pgPolicy("shift_signups_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "shift_signups_role_check",
      sql`role = ANY (ARRAY['lead'::text, 'grill_master'::text, 'batter_maker'::text, 'fluffer'::text, 'volunteer'::text, 'water'::text, 'pump_trucks'::text, 'placement'::text, 'power_hookup'::text, 'burn_barrel'::text, 'compost_recycling'::text])`,
    ),
    check(
      "shift_signups_status_check",
      sql`status = ANY (ARRAY['signed_up'::text, 'confirmed'::text, 'completed'::text, 'no_show'::text])`,
    ),
  ],
);
