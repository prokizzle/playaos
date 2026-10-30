import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgPolicy,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { applications } from "./applications";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Interview domain tables — prefer `@playa-os/db/schema/interviews` when you only need booking / interviewer satellites.
 * See ADR-064.
 */

export const bookingLinks = pgTable(
  "booking_links",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    slug: text().notNull(),
    title: text().default("Interview").notNull(),
    description: text(),
    durationMinutes: integer("duration_minutes").default(45).notNull(),
    bufferBeforeMinutes: integer("buffer_before_minutes").default(0).notNull(),
    bufferAfterMinutes: integer("buffer_after_minutes").default(15).notNull(),
    minNoticeHours: integer("min_notice_hours").default(24).notNull(),
    maxDaysAhead: integer("max_days_ahead").default(30).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_booking_links_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "booking_links_org_id_organizations_id_fk",
    }),
    unique("booking_links_slug_key").on(table.slug),
    pgPolicy("booking_links_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const interviewers = pgTable(
  "interviewers",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    googleCalendarId: text("google_calendar_id").default("primary"),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    externalSchedulingUrl: text("external_scheduling_url"),
    schedulingType: text("scheduling_type").default("google"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_interviewers_active")
      .using("btree", table.isActive.asc().nullsLast().op("bool_ops"))
      .where(sql`(is_active = true)`),
    index("idx_interviewers_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "interviewers_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "interviewers_user_id_fkey",
    }).onDelete("cascade"),
    unique("interviewers_user_id_unique").on(table.userId),
    pgPolicy("interviewers_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "interviewers_scheduling_type_check",
      sql`scheduling_type = ANY (ARRAY['google'::text, 'external'::text, 'manual'::text])`,
    ),
  ],
);

export const interviewerAvailability = pgTable(
  "interviewer_availability",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    interviewerId: uuid("interviewer_id").notNull(),
    dayOfWeek: smallint("day_of_week").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    timezone: text().default("America/Los_Angeles").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_availability_interviewer").using("btree", table.interviewerId.asc().nullsLast().op("uuid_ops")),
    index("idx_interviewer_availability_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.interviewerId],
      foreignColumns: [interviewers.id],
      name: "interviewer_availability_interviewer_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "interviewer_availability_org_id_organizations_id_fk",
    }),
    pgPolicy("interviewer_availability_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("availability_time_order", sql`start_time < end_time`),
    check("interviewer_availability_day_of_week_check", sql`(day_of_week >= 0) AND (day_of_week <= 6)`),
  ],
);

export const availabilityOverrides = pgTable(
  "availability_overrides",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    interviewerId: uuid("interviewer_id").notNull(),
    overrideDate: date("override_date").notNull(),
    overrideType: text("override_type").notNull(),
    startTime: time("start_time"),
    endTime: time("end_time"),
    reason: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_availability_overrides_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    // Matches prod `btree (interviewer_id, override_date)` defaults (uuid_ops / date_ops).
    // Main's date_ops on interviewerId was a drizzle-kit pull artifact — no DB change.
    index("idx_overrides_date").using(
      "btree",
      table.interviewerId.asc().nullsLast().op("uuid_ops"),
      table.overrideDate.asc().nullsLast().op("date_ops"),
    ),
    foreignKey({
      columns: [table.interviewerId],
      foreignColumns: [interviewers.id],
      name: "availability_overrides_interviewer_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "availability_overrides_org_id_organizations_id_fk",
    }),
    pgPolicy("availability_overrides_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "availability_overrides_override_type_check",
      sql`override_type = ANY (ARRAY['block'::text, 'available'::text])`,
    ),
    check(
      "override_time_order",
      sql`(override_type = 'block'::text) OR ((start_time IS NOT NULL) AND (end_time IS NOT NULL) AND (start_time < end_time))`,
    ),
  ],
);

export const interviewBookingTokens = pgTable(
  "interview_booking_tokens",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    applicationId: uuid("application_id").notNull(),
    token: text().notNull().unique(),
    bookingLinkId: uuid("booking_link_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_booking_tokens_application").using("btree", table.applicationId.asc().nullsLast().op("uuid_ops")),
    index("idx_booking_tokens_token").using("btree", table.token.asc().nullsLast().op("text_ops")),
    index("idx_booking_tokens_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.applicationId],
      foreignColumns: [applications.id],
      name: "interview_booking_tokens_application_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.applicationId],
      foreignColumns: [applications.orgId, applications.id],
      name: "interview_booking_tokens_application_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.bookingLinkId],
      foreignColumns: [bookingLinks.id],
      name: "interview_booking_tokens_booking_link_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "interview_booking_tokens_org_id_fkey",
    }).onDelete("cascade"),
  ],
);

export const interviewBookings = pgTable(
  "interview_bookings",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    bookingLinkId: uuid("booking_link_id").notNull(),
    applicationId: uuid("application_id").notNull(),
    interviewerId: uuid("interviewer_id").notNull(),
    candidateName: text("candidate_name").notNull(),
    candidateEmail: text("candidate_email").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true, mode: "string" }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true, mode: "string" }).notNull(),
    candidateTimezone: text("candidate_timezone").notNull(),
    googleEventId: text("google_event_id"),
    status: text().default("confirmed").notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: "string" }),
    cancelledBy: text("cancelled_by"),
    cancellationReason: text("cancellation_reason"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_bookings_application").using("btree", table.applicationId.asc().nullsLast().op("uuid_ops")),
    index("idx_bookings_interviewer_time")
      .using(
        "btree",
        table.interviewerId.asc().nullsLast().op("uuid_ops"),
        table.startsAt.asc().nullsLast().op("timestamptz_ops"),
      )
      .where(sql`(status = 'confirmed'::text)`),
    index("idx_bookings_status").using(
      "btree",
      // No explicit opclasses: prod is `btree (status, starts_at)` with defaults.
      // `status` is text, so timestamptz_ops was invalid — a drizzle-kit pull artifact.
      table.status.asc().nullsLast(),
      table.startsAt.asc().nullsLast(),
    ),
    index("idx_interview_bookings_booking_link").using("btree", table.bookingLinkId.asc().nullsLast().op("uuid_ops")),
    index("idx_interview_bookings_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.applicationId],
      foreignColumns: [applications.id],
      name: "interview_bookings_application_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.applicationId],
      foreignColumns: [applications.orgId, applications.id],
      name: "interview_bookings_application_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.bookingLinkId],
      foreignColumns: [bookingLinks.id],
      name: "interview_bookings_booking_link_id_fkey",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.interviewerId],
      foreignColumns: [interviewers.id],
      name: "interview_bookings_interviewer_id_fkey",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "interview_bookings_org_id_organizations_id_fk",
    }),
    pgPolicy("interview_bookings_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("booking_time_order", sql`starts_at < ends_at`),
    check(
      "interview_bookings_status_check",
      sql`status = ANY (ARRAY['confirmed'::text, 'cancelled'::text, 'completed'::text, 'no_show'::text, 'expired'::text])`,
    ),
  ],
);

/**
 * Per-interviewer calendar feed bearer tokens. Server-only: RLS enabled with no
 * policies and no browser grants — read and rotated through dbAdmin. Kept off
 * `profiles`, whose org-wide SELECT would expose every admin's token to any member.
 */
export const profileCalendarFeedTokens = pgTable(
  "profile_calendar_feed_tokens",
  {
    profileId: uuid("profile_id").primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    token: uuid().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("profile_calendar_feed_tokens_token_key").on(table.token),
    index("profile_calendar_feed_tokens_org_id_idx").on(table.orgId),
    foreignKey({
      columns: [table.profileId],
      foreignColumns: [profiles.id],
      name: "profile_calendar_feed_tokens_profile_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "profile_calendar_feed_tokens_org_id_fkey",
    }).onDelete("cascade"),
  ],
).enableRLS();
