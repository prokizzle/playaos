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
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { ticketStatus, transportMode, vehiclePassStatus } from "./enums";
import { events } from "./events";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

export type EventParticipationStatus =
  | "pending"
  | "confirmed"
  | "waitlisted"
  | "declined"
  | "cancelled"
  | "legacy_unknown";

/**
 * Participation statuses that let a member see and select an event in the member portal.
 * Pending and waitlisted members still need the event to finish onboarding; legacy_unknown rows
 * are backfilled history. Declined and cancelled participations behave as if no row existed.
 */
export const MEMBER_VISIBLE_PARTICIPATION_STATUSES = [
  "pending",
  "confirmed",
  "waitlisted",
  "legacy_unknown",
] as const satisfies readonly EventParticipationStatus[];
type EventAttendanceResponse = "attending" | "not_attending" | "undecided";

/** Event registration and attendance intent; organization membership remains on profiles. */
export const eventParticipations = pgTable(
  "event_participations",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id").notNull(),
    profileId: uuid("profile_id").notNull(),
    status: text().$type<EventParticipationStatus>().default("pending").notNull(),
    attendanceResponse: text("attendance_response").$type<EventAttendanceResponse | null>(),
    arrivalDate: date("arrival_date"),
    departureDate: date("departure_date"),
    dietaryRestrictions: text("dietary_restrictions").array(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true, mode: "string" }),
    fieldsUpdatedAt: timestamp("fields_updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("event_participations_org_event_profile_key").on(table.orgId, table.eventId, table.profileId),
    unique("event_participations_org_event_id_key").on(table.orgId, table.eventId, table.id),
    // Referenced by a participation signature's foreign key, so signer and event cannot drift (playa-0i3qp.11.106).
    unique("event_participations_org_event_id_profile_key").on(table.orgId, table.eventId, table.id, table.profileId),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "event_participations_org_id_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "event_participations_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.profileId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "event_participations_profile_same_org_fkey",
    }).onDelete("cascade"),
    index("event_participations_org_event_status_idx").on(table.orgId, table.eventId, table.status),
    index("event_participations_org_profile_idx").on(table.orgId, table.profileId),
    check(
      "event_participations_status_check",
      sql`status IN ('pending', 'confirmed', 'waitlisted', 'declined', 'cancelled', 'legacy_unknown')`,
    ),
    check(
      "event_participations_attendance_response_check",
      sql`attendance_response IS NULL OR attendance_response IN ('attending', 'not_attending', 'undecided')`,
    ),
    check(
      "event_participations_dates_check",
      sql`arrival_date IS NULL OR departure_date IS NULL OR arrival_date <= departure_date`,
    ),
    pgPolicy("event_participations_select_self_or_admin", {
      for: "select",
      to: ["authenticated"],
      using: sql`(profile_id = ANY(public.current_profile_ids_in_org(org_id)) OR public.current_is_org_admin(org_id))`,
    }),
  ],
).enableRLS();

/** Optional festival and camp logistics; nonprofit participation does not require playa fields. */
export const campParticipationDetails = pgTable(
  "camp_participation_details",
  {
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id").notNull(),
    participationId: uuid("participation_id").notNull(),
    isBuildCrew: boolean("is_build_crew"),
    isStrikeCrew: boolean("is_strike_crew"),
    transportMode: transportMode("transport_mode"),
    ticketStatus: ticketStatus("ticket_status"),
    ticketConfirmationNumber: text("ticket_confirmation_number"),
    vehiclePassStatus: vehiclePassStatus("vehicle_pass_status"),
    vehiclePassConfirmation: text("vehicle_pass_confirmation"),
    ticketNotes: text("ticket_notes"),
    hasWillCallTicket: boolean("has_will_call_ticket"),
    wantsBikeRental: boolean("wants_bike_rental"),
    bikeTypePreference: text("bike_type_preference"),
    cookOrCleanPreference: text("cook_or_clean_preference"),
    arrivalTime: text("arrival_time"),
    buildArrivalDate: date("build_arrival_date"),
    burnerBusArrivalDate: date("burner_bus_arrival_date"),
    burnerBusArrivalTime: text("burner_bus_arrival_time"),
    burnerAirArrivalDate: date("burner_air_arrival_date"),
    burnerAirArrivalTime: text("burner_air_arrival_time"),
    privatePlaneArrivalDate: date("private_plane_arrival_date"),
    privatePlaneArrivalTime: text("private_plane_arrival_time"),
    departureTime: text("departure_time"),
    departureTransportMode: transportMode("departure_transport_mode"),
    burnerBusDepartureDate: date("burner_bus_departure_date"),
    burnerBusDepartureTime: text("burner_bus_departure_time"),
    burnerAirDepartureDate: date("burner_air_departure_date"),
    burnerAirDepartureTime: text("burner_air_departure_time"),
    privatePlaneDepartureDate: date("private_plane_departure_date"),
    privatePlaneDepartureTime: text("private_plane_departure_time"),
    shelterWizardDone: boolean("shelter_wizard_done"),
    containerService: text("container_service"),
    containerItemCount: integer("container_item_count"),
    containerShippingNotes: text("container_shipping_notes"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.orgId, table.eventId, table.participationId],
      name: "camp_participation_details_pkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.participationId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.id],
      name: "camp_participation_details_participation_same_event_fkey",
    }).onDelete("cascade"),
    check(
      "camp_participation_details_container_item_count_check",
      sql`container_item_count IS NULL OR container_item_count >= 0`,
    ),
    pgPolicy("camp_participation_details_select_self_or_admin", {
      for: "select",
      to: ["authenticated"],
      using: sql`(EXISTS (SELECT 1 FROM public.event_participations p WHERE p.org_id = camp_participation_details.org_id AND p.event_id = camp_participation_details.event_id AND p.id = camp_participation_details.participation_id AND p.profile_id = ANY(public.current_profile_ids_in_org(p.org_id))) OR public.current_is_org_admin(org_id))`,
    }),
  ],
).enableRLS();

/** Typed work-weekend RSVP facts; amount_paid remains source evidence, not a payment transaction. */
export const workWeekendParticipationDetails = pgTable(
  "work_weekend_participation_details",
  {
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id").notNull(),
    participationId: uuid("participation_id").notNull(),
    nightsAttending: jsonb("nights_attending").notNull().default([]),
    isDayTripOnly: boolean("is_day_trip_only").notNull().default(false),
    owesFood: boolean("owes_food"),
    amountPaid: numeric("amount_paid", { precision: 10, scale: 2 }),
    notes: text(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.eventId, table.participationId] }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.participationId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.id],
      name: "work_weekend_participation_details_participation_same_event_fkey",
    }).onDelete("cascade"),
    pgPolicy("work_weekend_participation_details_select_self_or_admin", {
      for: "select",
      to: ["authenticated"],
      using: sql`(EXISTS (SELECT 1 FROM public.event_participations p WHERE p.org_id = work_weekend_participation_details.org_id AND p.event_id = work_weekend_participation_details.event_id AND p.id = work_weekend_participation_details.participation_id AND p.profile_id = ANY(public.current_profile_ids_in_org(p.org_id))) OR public.current_is_org_admin(org_id))`,
    }),
  ],
).enableRLS();

/** Work-weekend content and source lifecycle evidence retained during legacy conversion. */
export const workWeekendEventDetails = pgTable(
  "work_weekend_event_details",
  {
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id").notNull(),
    sourceYear: integer("source_year").notNull(),
    sourceCreatedAt: timestamp("source_created_at", { withTimezone: true, mode: "string" }),
    sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true, mode: "string" }),
    sourceIsActive: boolean("source_is_active"),
    heroImageUrl: text("hero_image_url"),
    tagline: text(),
    detailsMarkdown: text("details_markdown"),
    itinerary: jsonb().notNull().default([]),
    packingList: jsonb("packing_list").notNull().default([]),
    directionsUrl: text("directions_url"),
    directionsNotes: text("directions_notes"),
    groupChatUrl: text("group_chat_url"),
    registrationDeadline: date("registration_deadline"),
    availableNights: jsonb("available_nights").notNull().default([]),
    costPerNight: numeric("cost_per_night", { precision: 10, scale: 2 }),
    airbnbCostPerPerson: numeric("airbnb_cost_per_person", { precision: 10, scale: 2 }),
    foodCostPerPerson: numeric("food_cost_per_person", { precision: 10, scale: 2 }),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.eventId] }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "work_weekend_event_details_event_same_org_fkey",
    }).onDelete("cascade"),
    pgPolicy("work_weekend_event_details_select_org_admin", {
      for: "select",
      to: ["authenticated"],
      using: sql`public.current_is_org_admin(org_id)`,
    }),
  ],
).enableRLS();

/** Multi-valued participation categories do not grant organization permissions. */
export const eventParticipationRoles = pgTable(
  "event_participation_roles",
  {
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id").notNull(),
    participationId: uuid("participation_id").notNull(),
    role: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.orgId, table.eventId, table.participationId, table.role],
      name: "event_participation_roles_pkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.participationId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.id],
      name: "event_participation_roles_participation_same_event_fkey",
    }).onDelete("cascade"),
    check("event_participation_roles_role_check", sql`length(btrim(role)) BETWEEN 1 AND 80`),
    pgPolicy("event_participation_roles_select_self_or_admin", {
      for: "select",
      to: ["authenticated"],
      using: sql`(EXISTS (SELECT 1 FROM public.event_participations p WHERE p.org_id = event_participation_roles.org_id AND p.event_id = event_participation_roles.event_id AND p.id = event_participation_roles.participation_id AND p.profile_id = ANY(public.current_profile_ids_in_org(p.org_id))) OR public.current_is_org_admin(org_id))`,
    }),
  ],
).enableRLS();
