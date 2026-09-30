import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Summer-camp (work-weekend) events + member RSVPs (PLA-1270).
 * Hand-maintained domain module (ADR-064).
 */

export const summerCampEvents = pgTable(
  "summer_camp_events",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    name: text().notNull(),
    year: integer().notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    location: text(),
    description: text(),
    maxAttendees: integer("max_attendees"),
    isActive: boolean("is_active").default(true).notNull(),
    heroImageUrl: text("hero_image_url"),
    tagline: text(),
    detailsMarkdown: text("details_markdown"),
    itinerary: jsonb().default([]).notNull(),
    packingList: jsonb("packing_list").default([]).notNull(),
    directionsUrl: text("directions_url"),
    directionsNotes: text("directions_notes"),
    groupChatUrl: text("group_chat_url"),
    registrationDeadline: date("registration_deadline"),
    availableNights: jsonb("available_nights").default([]).notNull(),
    costPerNight: numeric("cost_per_night", { precision: 10, scale: 2 }),
    airbnbCostPerPerson: numeric("airbnb_cost_per_person", { precision: 10, scale: 2 }),
    foodCostPerPerson: numeric("food_cost_per_person", { precision: 10, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "summer_camp_events_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    unique("summer_camp_events_org_year_key").on(table.orgId, table.year),
    check("summer_camp_events_dates_check", sql`start_date <= end_date`),
    check("summer_camp_events_max_attendees_check", sql`(max_attendees IS NULL) OR (max_attendees > 0)`),
    index("idx_summer_camp_events_org_active").using(
      "btree",
      table.orgId.asc().nullsLast(),
      table.isActive.asc().nullsLast(),
    ),
    pgPolicy("summer_camp_events_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id()) AND is_active`,
    }),
    pgPolicy("summer_camp_events_admin_all", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id()) AND current_is_org_admin(org_id)`,
      withCheck: sql`(org_id = current_org_id()) AND current_is_org_admin(org_id)`,
    }),
  ],
).enableRLS();

export const summerCampRsvps = pgTable(
  "summer_camp_rsvps",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    userId: uuid("user_id").notNull(),
    eventId: uuid("event_id").notNull(),
    status: text().default("pending").notNull(),
    nightsAttending: jsonb("nights_attending").default([]).notNull(),
    isDayTripOnly: boolean("is_day_trip_only").default(false).notNull(),
    dietaryRestrictions: text("dietary_restrictions"),
    owesFood: boolean("owes_food").default(true).notNull(),
    amountPaid: numeric("amount_paid", { precision: 10, scale: 2 }).default("0").notNull(),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "summer_camp_rsvps_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "summer_camp_rsvps_user_id_profiles_id_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.eventId],
      foreignColumns: [summerCampEvents.id],
      name: "summer_camp_rsvps_event_id_summer_camp_events_id_fk",
    }).onDelete("cascade"),
    unique("summer_camp_rsvps_event_user_key").on(table.eventId, table.userId),
    check(
      "summer_camp_rsvps_status_check",
      sql`status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'cancelled'::text])`,
    ),
    index("idx_summer_camp_rsvps_org_event").using(
      "btree",
      table.orgId.asc().nullsLast(),
      table.eventId.asc().nullsLast(),
    ),
    index("idx_summer_camp_rsvps_org_user").using(
      "btree",
      table.orgId.asc().nullsLast(),
      table.userId.asc().nullsLast(),
    ),
    pgPolicy("summer_camp_rsvps_select_own_or_admin", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id()) AND ((user_id = current_profile_id()) OR current_is_org_admin(org_id))`,
    }),
    pgPolicy("summer_camp_rsvps_insert_own", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`(org_id = current_org_id()) AND (user_id = current_profile_id()) AND summer_camp_event_open_in_org(event_id, org_id)`,
    }),
    pgPolicy("summer_camp_rsvps_update_own", {
      as: "permissive",
      for: "update",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id()) AND (user_id = current_profile_id())`,
      withCheck: sql`(org_id = current_org_id()) AND (user_id = current_profile_id()) AND summer_camp_event_in_org(event_id, org_id)`,
    }),
    pgPolicy("summer_camp_rsvps_admin_all", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id()) AND current_is_org_admin(org_id)`,
      withCheck: sql`(org_id = current_org_id()) AND current_is_org_admin(org_id) AND summer_camp_event_in_org(event_id, org_id)`,
    }),
  ],
).enableRLS();
