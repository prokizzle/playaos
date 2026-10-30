import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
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
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { documents } from "./documents";
import { bikeOwnership } from "./enums";
import { eventParticipations } from "./event-participation";
import { events } from "./events";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Bikes domain tables — prefer `@playa-os/db/schema/bikes`.
 * See ADR-064.
 */

export const bikeTypes = pgTable(
  "bike_types",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    description: text(),
    dailyRate: numeric("daily_rate", { precision: 10, scale: 2 }).default("0").notNull(),
    depositAmount: numeric("deposit_amount", { precision: 10, scale: 2 }).default("50.00").notNull(),
    isActive: boolean("is_active").default(true),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_bike_types_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "bike_types_org_id_organizations_id_fk",
    }),
    unique("bike_types_name_key").on(table.name),
    unique("bike_types_org_id_id_key").on(table.orgId, table.id),
    pgPolicy("bike_types_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const bikeInventory = pgTable(
  "bike_inventory",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    bikeId: text("bike_id").notNull(),
    typeId: uuid("type_id").notNull(),
    status: text().default("available").notNull(),
    currentRenterId: uuid("current_renter_id"),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    ownershipType: bikeOwnership("ownership_type").default("camp_owned"),
    ownerId: uuid("owner_id"),
    orgId: uuid("org_id").notNull(),
    reservationVersion: bigint("reservation_version", { mode: "number" }).default(0).notNull(),
  },
  (table) => [
    index("idx_bike_inventory_current_renter").using("btree", table.currentRenterId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_inventory_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_inventory_owner").using("btree", table.ownerId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_inventory_status").using("btree", table.status.asc().nullsLast().op("text_ops")),
    index("idx_bike_inventory_type").using("btree", table.typeId.asc().nullsLast().op("uuid_ops")),
    unique("bike_inventory_org_id_id_key").on(table.orgId, table.id),
    index("idx_bike_ownership").using("btree", table.ownershipType.asc().nullsLast().op("enum_ops")),
    foreignKey({
      columns: [table.orgId, table.currentRenterId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "bike_inventory_current_renter_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "bike_inventory_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.ownerId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "bike_inventory_owner_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.typeId],
      foreignColumns: [bikeTypes.orgId, bikeTypes.id],
      name: "bike_inventory_type_same_org_fkey",
    }),
    unique("bike_inventory_bike_id_key").on(table.bikeId),
    pgPolicy("bike_inventory_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "bike_inventory_status_check",
      sql`status = ANY (ARRAY['available'::text, 'rented'::text, 'maintenance'::text, 'retired'::text])`,
    ),
  ],
);

export const bikeRentals = pgTable(
  "bike_rentals",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    memberId: uuid("member_id").notNull(),
    bikeId: uuid("bike_id"),
    typeId: uuid("type_id").notNull(),
    year: integer(),
    status: text().default("pending_waiver").notNull(),
    waiverSignedAt: timestamp("waiver_signed_at", { withTimezone: true, mode: "string" }),
    waiverDocumentId: uuid("waiver_document_id"),
    paymentTransactionId: text("payment_transaction_id"),
    depositPaid: boolean("deposit_paid").default(false),
    depositAmount: numeric("deposit_amount", { precision: 10, scale: 2 }),
    checkedOutAt: timestamp("checked_out_at", { withTimezone: true, mode: "string" }),
    checkedOutBy: uuid("checked_out_by"),
    returnedAt: timestamp("returned_at", { withTimezone: true, mode: "string" }),
    returnedTo: uuid("returned_to"),
    depositStatus: text("deposit_status"),
    damageNotes: text("damage_notes"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id"),
  },
  (table) => [
    index("idx_bike_rentals_bike").using("btree", table.bikeId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_checked_out_by").using("btree", table.checkedOutBy.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_member").using("btree", table.memberId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_returned_to").using("btree", table.returnedTo.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_status").using("btree", table.status.asc().nullsLast().op("text_ops")),
    index("idx_bike_rentals_type").using("btree", table.typeId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_waiver_doc").using("btree", table.waiverDocumentId.asc().nullsLast().op("uuid_ops")),
    index("idx_bike_rentals_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    index("bike_rentals_org_event_status_idx").on(table.orgId, table.eventId, table.status),
    uniqueIndex("bike_rentals_active_event_bike_key")
      .on(table.orgId, table.eventId, table.bikeId)
      .where(
        sql`${table.eventId} IS NOT NULL AND ${table.bikeId} IS NOT NULL AND ${table.status} IN ('pending_waiver', 'pending_payment', 'reserved', 'checked_out')`,
      ),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "bike_rentals_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.checkedOutBy],
      foreignColumns: [profiles.id],
      name: "bike_rentals_checked_out_by_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.bikeId],
      foreignColumns: [bikeInventory.orgId, bikeInventory.id],
      name: "bike_rentals_bike_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.memberId],
      foreignColumns: [profiles.orgId, profiles.id],
      name: "bike_rentals_member_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "bike_rentals_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.returnedTo],
      foreignColumns: [profiles.id],
      name: "bike_rentals_returned_to_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.memberId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "bike_rentals_participant_same_event_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.typeId],
      foreignColumns: [bikeTypes.orgId, bikeTypes.id],
      name: "bike_rentals_type_same_org_fkey",
    }),
    foreignKey({
      columns: [table.waiverDocumentId],
      foreignColumns: [documents.id],
      name: "bike_rentals_waiver_document_id_fkey",
    }),
    pgPolicy("bike_rentals_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "bike_rentals_deposit_status_check",
      sql`deposit_status = ANY (ARRAY['pending'::text, 'refunded'::text, 'forfeited'::text])`,
    ),
    check(
      "bike_rentals_status_check",
      sql`status = ANY (ARRAY['pending_waiver'::text, 'pending_payment'::text, 'reserved'::text, 'checked_out'::text, 'returned'::text, 'cancelled'::text])`,
    ),
    check("bike_rentals_legacy_year_required", sql`event_id IS NOT NULL OR year IS NOT NULL`),
  ],
);

/**
 * Consent-audit trail for DustJunkie bike-rental requests (ADR-091, PLA-1205, amends
 * ADR-088 §7). Records ONLY that a request was made and what was consented to — never
 * the full request. No phone or billing address here; those still pass straight through
 * to DustJunkie unstored (ADR-088 §7 unchanged on that point).
 *
 * Written ONLY via `dbAdmin`, after a successful vendor call, inside the same
 * transaction as the request's profile-name backfill. There is no write RLS policy.
 *
 * `(orgId, profileId, bikeModel, bikeType)` + `createdAt` supports the short-window
 * (5 min) duplicate-submit lookup in `submitMemberBikeRentalRequest` — a plain index,
 * not unique, because a legitimate re-submit after the window must succeed.
 */
export const bikeRentalConsents = pgTable(
  "bike_rental_consents",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    profileId: uuid("profile_id").notNull(),
    /** DustJunkie's id for the request. Null only if the vendor call failed before returning one. */
    dustjunkieRequestId: text("dustjunkie_request_id"),
    waiverVersion: text("waiver_version").notNull(),
    /** sha256 of the waiver text shown at submit time, to verify later which version was seen. */
    waiverTextHash: text("waiver_text_hash").notNull(),
    agreementCheckboxes: jsonb("agreement_checkboxes").notNull(),
    bikeModel: text("bike_model").notNull(),
    bikeType: text("bike_type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_bike_rental_consents_org_profile_created").using(
      "btree",
      table.orgId.asc().nullsLast(),
      table.profileId.asc().nullsLast(),
      table.createdAt.asc().nullsLast(),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "bike_rental_consents_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.profileId],
      foreignColumns: [profiles.id],
      name: "bike_rental_consents_profile_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("bike_rental_consents_select_own_or_admin", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(current_is_org_admin(org_id) OR (profile_id = ANY (current_profile_ids_in_org(org_id))))`,
    }),
  ],
);
