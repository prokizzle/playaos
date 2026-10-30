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
  primaryKey,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { ticketStatus, transportMode, vehiclePassStatus } from "./enums";
import { events } from "./events";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Camp-years domain tables — prefer `@playa-os/db/schema/camp-years`.
 * See ADR-064.
 */

export const campSettings = pgTable(
  "camp_settings",
  {
    key: text().notNull(),
    value: text().notNull(),
    description: text(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedBy: uuid("updated_by"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.key], name: "camp_settings_pkey" }),
    index("idx_camp_settings_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "camp_settings_org_id_organizations_id_fk",
    }),
    pgPolicy("camp_settings_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const campYears = pgTable(
  "camp_years",
  {
    year: integer().notNull(),
    status: text().default("planning").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }),
    finalizedAt: timestamp("finalized_at", { withTimezone: true, mode: "string" }),
    rolledFromYear: integer("rolled_from_year"),
    lessonsLearned: text("lessons_learned"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_camp_years_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_camp_years_rolled_from").using("btree", table.rolledFromYear.asc().nullsLast().op("int4_ops")),
    uniqueIndex("camp_years_one_active_per_org")
      .using("btree", table.orgId.asc().nullsLast().op("uuid_ops"))
      .where(sql`status = 'active'`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "camp_years_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.rolledFromYear, table.orgId],
      foreignColumns: [table.year, table.orgId],
      name: "camp_years_rolled_from_year_fkey",
    }),
    primaryKey({ columns: [table.year, table.orgId], name: "camp_years_pkey" }),
    pgPolicy("camp_years_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("camp_years_status_check", sql`status = ANY (ARRAY['planning'::text, 'active'::text, 'finalized'::text])`),
  ],
);

export const memberCampYears = pgTable(
  "member_camp_years",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    year: integer().notNull(),
    isBuildWeek: boolean("is_build_week"),
    isStrike: boolean("is_strike"),
    arrivalDate: date("arrival_date"),
    arrivalTime: text("arrival_time"),
    buildArrivalDate: date("build_arrival_date"),
    transportMode: transportMode("transport_mode"),
    burnerBusArrivalDate: date("burner_bus_arrival_date"),
    burnerBusArrivalTime: time("burner_bus_arrival_time"),
    burnerAirArrivalDate: date("burner_air_arrival_date"),
    burnerAirArrivalTime: time("burner_air_arrival_time"),
    privatePlaneArrivalDate: date("private_plane_arrival_date"),
    privatePlaneArrivalTime: time("private_plane_arrival_time"),
    departureDate: date("departure_date"),
    departureTime: text("departure_time"),
    departureTransportMode: transportMode("departure_transport_mode"),
    burnerBusDepartureDate: date("burner_bus_departure_date"),
    burnerBusDepartureTime: time("burner_bus_departure_time"),
    burnerAirDepartureDate: date("burner_air_departure_date"),
    burnerAirDepartureTime: time("burner_air_departure_time"),
    privatePlaneDepartureDate: date("private_plane_departure_date"),
    privatePlaneDepartureTime: time("private_plane_departure_time"),
    ticketStatus: ticketStatus("ticket_status"),
    ticketConfirmationNumber: text("ticket_confirmation_number"),
    ticketNotes: text("ticket_notes"),
    hasWillCallTicket: boolean("has_will_call_ticket"),
    vehiclePassStatus: vehiclePassStatus("vehicle_pass_status"),
    vehiclePassConfirmation: text("vehicle_pass_confirmation"),
    wantsBikeRental: boolean("wants_bike_rental"),
    bikeTypePreference: text("bike_type_preference"),
    cookOrCleanPreference: text("cook_or_clean_preference"),
    containerService: text("container_service"),
    containerItemCount: integer("container_item_count"),
    containerShippingNotes: text("container_shipping_notes"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    attendanceResponse: text("attendance_response"),
    orgId: uuid("org_id").notNull(),
    shelterWizardDone: boolean("shelter_wizard_done").default(false).notNull(),
  },
  (table) => [
    index("idx_member_camp_years_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_camp_years_ticket")
      .using("btree", table.ticketStatus.asc().nullsLast().op("enum_ops"))
      .where(sql`(ticket_status IS NOT NULL)`),
    index("idx_member_camp_years_vehicle_pass")
      .using("btree", table.vehiclePassStatus.asc().nullsLast().op("enum_ops"))
      .where(sql`(vehicle_pass_status IS NOT NULL)`),
    index("idx_member_camp_years_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    index("idx_member_camp_years_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_camp_years_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "member_camp_years_user_id_fkey",
    }).onDelete("cascade"),
    unique("member_camp_years_user_id_year_org_id_key").on(table.userId, table.year, table.orgId),
    pgPolicy("member_camp_years_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "member_camp_years_attendance_response_check",
      sql`attendance_response = ANY (ARRAY['attending'::text, 'not_attending'::text, 'undecided'::text])`,
    ),
  ],
);

export const importantDates = pgTable(
  "important_dates",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    eventId: uuid("event_id"),
    title: text().notNull(),
    slug: text(),
    isSystem: boolean("is_system").default(false),
    description: text(),
    date: date().notNull(),
    category: text(),
    isVisible: boolean("is_visible").default(true),
    year: integer().notNull(),
    notifyDaysBefore: integer("notify_days_before").array(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
    endDate: date("end_date"),
  },
  (table) => [
    index("idx_important_dates_date").using("btree", table.date.asc().nullsLast().op("date_ops")),
    index("idx_important_dates_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_important_dates_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    index("important_dates_org_event_idx").on(table.orgId, table.eventId).where(sql`${table.eventId} IS NOT NULL`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "important_dates_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "important_dates_event_same_org_fkey",
    }),
    pgPolicy("important_dates_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "important_dates_category_check",
      sql`category = ANY (ARRAY['dues'::text, 'documents'::text, 'tickets'::text, 'event'::text, 'other'::text, 'system'::text])`,
    ),
    check("important_dates_end_date_check", sql`(end_date IS NULL) OR (end_date >= date)`),
  ],
);
