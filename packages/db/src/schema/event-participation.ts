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
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { ticketStatus, transportMode, vehiclePassStatus } from "./enums";
import { events } from "./events";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

type EventParticipationStatus = "pending" | "confirmed" | "waitlisted" | "declined" | "cancelled" | "legacy_unknown";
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
  },
  (table) => [
    unique("event_participations_org_event_profile_key").on(table.orgId, table.eventId, table.profileId),
    unique("event_participations_org_event_id_key").on(table.orgId, table.eventId, table.id),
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
    wantsBikeRental: boolean("wants_bike_rental"),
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
