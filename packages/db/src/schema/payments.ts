import { sql } from "drizzle-orm";
import {
  boolean,
  check,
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
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { duesType, scholarshipStatus } from "./enums";
import { eventParticipations } from "./event-participation";
import { events } from "./events";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Payments domain tables — prefer `@playa-os/db/schema/payments` for dues / fees / scholarships.
 * See ADR-064.
 */

export const feeTiers = pgTable(
  "fee_tiers",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    eventId: uuid("event_id"),
    name: text().notNull(),
    displayName: text("display_name").notNull(),
    amount: numeric({ precision: 10, scale: 2 }).notNull(),
    year: integer(),
    isActive: boolean("is_active").default(true),
    guideline: text(),
    description: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
    eligibilityRules: jsonb("eligibility_rules").default([]).notNull(),
  },
  (table) => [
    index("idx_fee_tiers_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "fee_tiers_event_same_org_fkey",
    }),
    unique("fee_tiers_org_event_id_key").on(table.orgId, table.eventId, table.id),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "fee_tiers_org_id_organizations_id_fk",
    }),
    uniqueIndex("fee_tiers_legacy_org_name_year_key")
      .on(table.orgId, table.name, table.year)
      .where(sql`${table.eventId} IS NULL`),
    uniqueIndex("fee_tiers_event_org_name_key")
      .on(table.orgId, table.eventId, table.name)
      .where(sql`${table.eventId} IS NOT NULL`),
    check("fee_tiers_event_or_legacy_year_check", sql`${table.eventId} IS NOT NULL OR ${table.year} IS NOT NULL`),
    pgPolicy("fee_tiers_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

/** Member choice of a fee tier for one event. Annual choices remain on the legacy profile field. */
export const eventDuesPreferences = pgTable(
  "event_dues_preferences",
  {
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id").notNull(),
    profileId: uuid("profile_id").notNull(),
    feeTierId: uuid("fee_tier_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.eventId, table.profileId], name: "event_dues_preferences_pkey" }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.profileId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "event_dues_preferences_participation_same_event_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.eventId, table.feeTierId],
      foreignColumns: [feeTiers.orgId, feeTiers.eventId, feeTiers.id],
      name: "event_dues_preferences_fee_tier_same_event_fkey",
    }).onDelete("restrict"),
    pgPolicy("event_dues_preferences_select_self_or_admin", {
      for: "select",
      to: ["authenticated"],
      using: sql`(profile_id = ANY(public.current_profile_ids_in_org(org_id)) OR public.current_is_org_admin(org_id))`,
    }),
  ],
).enableRLS();

export const duesCollections = pgTable(
  "dues_collections",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    eventId: uuid("event_id"),
    title: text().notNull(),
    campYear: integer("camp_year"),
    crowdedCollectionId: text("crowded_collection_id"),
    status: text().notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    index("idx_dues_collections_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "dues_collections_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "dues_collections_event_same_org_fkey",
    }),
    unique("dues_collections_org_id_key").on(table.orgId, table.id),
    unique("dues_collections_org_event_id_key").on(table.orgId, table.eventId, table.id),
    unique("dues_collections_crowded_collection_id_key").on(table.crowdedCollectionId),
    check("dues_collections_status_check", sql`status = ANY (ARRAY['draft'::text, 'active'::text, 'closed'::text])`),
    check(
      "dues_collections_event_or_legacy_year_check",
      sql`${table.eventId} IS NOT NULL OR ${table.campYear} IS NOT NULL`,
    ),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    givebutterTransactionId: text("givebutter_transaction_id"),
    givebutterCampaignId: text("givebutter_campaign_id"),
    amount: numeric({ precision: 10, scale: 2 }).notNull(),
    paymentMethod: text("payment_method"),
    paymentStatus: text("payment_status").default("pending"),
    paymentDate: timestamp("payment_date", { withTimezone: true, mode: "string" }),
    rawWebhookData: jsonb("raw_webhook_data"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    userId: uuid("user_id"),
    refundedAt: timestamp("refunded_at", { withTimezone: true, mode: "string" }),
    orgId: uuid("org_id").notNull(),
    crowdedIntentId: text("crowded_intent_id"),
    crowdedPaymentId: text("crowded_payment_id"),
    duesCollectionId: uuid("dues_collection_id"),
    paymentUrl: text("payment_url"),
  },
  (table) => [
    index("idx_payments_date").using("btree", table.paymentDate.asc().nullsLast().op("timestamptz_ops")),
    index("idx_payments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("payments_org_givebutter_campaign_idx")
      .on(table.orgId, table.givebutterCampaignId)
      .where(sql`${table.givebutterCampaignId} IS NOT NULL`),
    index("idx_payments_refunded_at")
      .using("btree", table.refundedAt.asc().nullsLast().op("timestamptz_ops"))
      .where(sql`(refunded_at IS NOT NULL)`),
    index("idx_payments_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "payments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "payments_user_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.duesCollectionId],
      foreignColumns: [duesCollections.orgId, duesCollections.id],
      name: "payments_dues_collection_same_org_fkey",
    }),
    unique("payments_givebutter_transaction_id_key").on(table.givebutterTransactionId),
    unique("payments_crowded_payment_id_key").on(table.crowdedPaymentId),
    // playa-0i3qp.11.68: one payment per Crowded intent; the success webhook completes it in place.
    uniqueIndex("payments_crowded_intent_id_key")
      .on(table.crowdedIntentId)
      .where(sql`${table.crowdedIntentId} IS NOT NULL`),
    pgPolicy("payments_delete", {
      as: "permissive",
      for: "delete",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = payments.org_id)))))`,
    }),
    pgPolicy("payments_update", { as: "permissive", for: "update", to: ["authenticated"] }),
    pgPolicy("payments_insert", { as: "permissive", for: "insert", to: ["authenticated"] }),
    pgPolicy("payments_select", { as: "permissive", for: "select", to: ["authenticated"] }),
    check(
      "payments_payment_status_check",
      sql`payment_status = ANY (ARRAY['pending'::text, 'succeeded'::text, 'failed'::text, 'refunded'::text])`,
    ),
  ],
);

export const duesPayments = pgTable(
  "dues_payments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    eventId: uuid("event_id"),
    paymentId: uuid("payment_id").notNull(),
    userId: uuid("user_id"),
    description: text().notNull(),
    itemType: text("item_type"),
    price: numeric({ precision: 10, scale: 2 }).notNull(),
    discount: numeric({ precision: 10, scale: 2 }).default("0"),
    total: numeric({ precision: 10, scale: 2 }).notNull(),
    quantity: integer().default(1),
    category: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    givebutterTicketId: text("givebutter_ticket_id"),
    duesType: duesType("dues_type"),
    feeTierId: uuid("fee_tier_id"),
    year: integer(),
    paidByUserId: uuid("paid_by_user_id"),
    refunded: boolean().default(false),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_dues_payments_category").using("btree", table.category.asc().nullsLast().op("text_ops")),
    index("idx_dues_payments_fee_tier").using("btree", table.feeTierId.asc().nullsLast().op("uuid_ops")),
    index("idx_dues_payments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_dues_payments_paid_by").using("btree", table.paidByUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_dues_payments_payment").using("btree", table.paymentId.asc().nullsLast().op("uuid_ops")),
    index("idx_dues_payments_refunded")
      .using("btree", table.refunded.asc().nullsLast().op("bool_ops"))
      .where(sql`(refunded = true)`),
    index("idx_dues_payments_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.feeTierId],
      foreignColumns: [feeTiers.id],
      name: "dues_payments_fee_tier_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "dues_payments_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.feeTierId],
      foreignColumns: [feeTiers.orgId, feeTiers.eventId, feeTiers.id],
      name: "dues_payments_org_event_fee_tier_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "dues_payments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.paidByUserId],
      foreignColumns: [profiles.id],
      name: "dues_payments_paid_by_user_id_fkey",
    }),
    foreignKey({
      columns: [table.paymentId],
      foreignColumns: [payments.id],
      name: "payment_line_items_payment_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "dues_payments_user_id_profiles_fkey",
    }).onDelete("restrict"),
    unique("dues_payments_givebutter_ticket_id_key").on(table.givebutterTicketId),
    pgPolicy("dues_payments_delete", {
      as: "permissive",
      for: "delete",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = dues_payments.org_id)))))`,
    }),
    pgPolicy("dues_payments_update", { as: "permissive", for: "update", to: ["authenticated"] }),
    pgPolicy("dues_payments_insert", { as: "permissive", for: "insert", to: ["authenticated"] }),
    pgPolicy("dues_payments_select", { as: "permissive", for: "select", to: ["authenticated"] }),
    check(
      "payment_line_items_category_check",
      sql`category = ANY (ARRAY['base_dues'::text, 'rv_dues'::text, 'donation'::text, 'other'::text])`,
    ),
  ],
);

export const feeAssignments = pgTable(
  "fee_assignments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    eventId: uuid("event_id"),
    userId: uuid("user_id").notNull(),
    year: integer(),
    feeTierId: uuid("fee_tier_id").notNull(),
    assignedAt: timestamp("assigned_at", { withTimezone: true, mode: "string" }).defaultNow(),
    assignedBy: uuid("assigned_by"),
    notes: text(),
    feeType: text("fee_type").default("base"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_fee_assignments_assigned_by").using("btree", table.assignedBy.asc().nullsLast().op("uuid_ops")),
    index("idx_fee_assignments_fee_tier").using("btree", table.feeTierId.asc().nullsLast().op("uuid_ops")),
    index("idx_fee_assignments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("fee_assignments_org_event_idx").on(table.orgId, table.eventId),
    index("idx_fee_assignments_user_year").using(
      "btree",
      // No opclasses: prod is `btree (user_id, year)` with defaults. int4_ops on
      // a uuid column is a drizzle-kit pull artifact and invalid for the type.
      table.userId.asc().nullsLast(),
      table.year.asc().nullsLast(),
    ),
    index("idx_fee_assignments_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.assignedBy],
      foreignColumns: [profiles.id],
      name: "fee_assignments_assigned_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.feeTierId],
      foreignColumns: [feeTiers.id],
      name: "fee_assignments_fee_tier_id_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "fee_assignments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "fee_assignments_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.userId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "fee_assignments_event_participant_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.feeTierId],
      foreignColumns: [feeTiers.orgId, feeTiers.eventId, feeTiers.id],
      name: "fee_assignments_org_event_fee_tier_fkey",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "fee_assignments_user_id_fkey",
    }).onDelete("cascade"),
    uniqueIndex("fee_assignments_legacy_user_type_year_key")
      .on(table.orgId, table.userId, table.year, table.feeType)
      .where(sql`${table.eventId} IS NULL`),
    uniqueIndex("fee_assignments_event_user_type_key")
      .on(table.orgId, table.eventId, table.userId, table.feeType)
      .where(sql`${table.eventId} IS NOT NULL`),
    check("fee_assignments_event_or_legacy_year_check", sql`${table.eventId} IS NOT NULL OR ${table.year} IS NOT NULL`),
    pgPolicy("fee_assignments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("fee_assignments_fee_type_check", sql`fee_type = ANY (ARRAY['base'::text, 'addon'::text])`),
  ],
);

export const discountCodes = pgTable(
  "discount_codes",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    code: text().notNull(),
    description: text(),
    discountType: text("discount_type").notNull(),
    discountValue: numeric("discount_value", { precision: 10, scale: 2 }).notNull(),
    appliesTo: text("applies_to").array(),
    maxUses: integer("max_uses"),
    currentUses: integer("current_uses").default(0),
    validFrom: timestamp("valid_from", { withTimezone: true, mode: "string" }),
    validUntil: timestamp("valid_until", { withTimezone: true, mode: "string" }),
    year: integer(),
    isActive: boolean("is_active").default(true),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
    // PLA-939: Givebutter-side linkage for this code (set by Slice 2 when the code is pushed to
    // Givebutter). Nullable — local-only codes carry no linkage until synced.
    givebutterDiscountCodeId: text("givebutter_discount_code_id"),
    givebutterCampaignId: text("givebutter_campaign_id"),
  },
  (table) => [
    index("idx_discount_codes_code")
      .using("btree", table.code.asc().nullsLast().op("text_ops"))
      .where(sql`(is_active = true)`),
    index("idx_discount_codes_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "discount_codes_org_id_organizations_id_fk",
    }),
    unique("discount_codes_org_id_id_key").on(table.orgId, table.id),
    // One code per camp, case-insensitive (playa-0i3qp.11.11); was a global unique(code).
    uniqueIndex("discount_codes_org_id_code_key").using("btree", sql`org_id`, sql`upper(code)`),
    pgPolicy("discount_codes_select_admin", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND current_is_org_admin(org_id))`,
    }),
    check(
      "discount_codes_discount_type_check",
      sql`discount_type = ANY (ARRAY['fixed'::text, 'percent'::text, 'set_price'::text])`,
    ),
  ],
);

export const discountCodeEvents = pgTable(
  "discount_code_events",
  {
    orgId: uuid("org_id").notNull(),
    discountCodeId: uuid("discount_code_id").notNull(),
    eventId: uuid("event_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "discount_code_events_event_same_org_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId, table.discountCodeId],
      foreignColumns: [discountCodes.orgId, discountCodes.id],
      name: "discount_code_events_code_same_org_fkey",
    }).onDelete("cascade"),
    index("discount_code_events_event_idx").on(table.orgId, table.eventId),
    primaryKey({ columns: [table.orgId, table.eventId, table.discountCodeId], name: "discount_code_events_pkey" }),
    pgPolicy("discount_code_events_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`cardinality(public.current_profile_ids_in_org(org_id)) > 0`,
    }),
  ],
).enableRLS();

export const discountsApplied = pgTable(
  "discounts_applied",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    eventId: uuid("event_id"),
    userId: uuid("user_id").notNull(),
    year: integer(),
    discountCodeId: uuid("discount_code_id").notNull(),
    appliedAt: timestamp("applied_at", { withTimezone: true, mode: "string" }).defaultNow(),
    appliedBy: uuid("applied_by"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_discounts_applied_by").using("btree", table.appliedBy.asc().nullsLast().op("uuid_ops")),
    index("idx_discounts_applied_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("discounts_applied_org_event_idx").on(table.orgId, table.eventId),
    index("idx_discounts_applied_user_year").using(
      "btree",
      // No opclasses: prod is `btree (user_id, year)` with defaults. int4_ops on
      // a uuid column is a drizzle-kit pull artifact and invalid for the type.
      table.userId.asc().nullsLast(),
      table.year.asc().nullsLast(),
    ),
    index("idx_discounts_applied_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.appliedBy],
      foreignColumns: [profiles.id],
      name: "discounts_applied_applied_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.discountCodeId],
      foreignColumns: [discountCodes.id],
      name: "discounts_applied_discount_code_id_fkey",
    }),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "discounts_applied_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "discounts_applied_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.userId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "discounts_applied_event_participant_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.discountCodeId],
      foreignColumns: [discountCodeEvents.orgId, discountCodeEvents.eventId, discountCodeEvents.discountCodeId],
      name: "discounts_applied_event_eligibility_fkey",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "discounts_applied_user_id_fkey",
    }).onDelete("cascade"),
    uniqueIndex("discounts_applied_legacy_user_year_code_key")
      .on(table.orgId, table.userId, table.year, table.discountCodeId)
      .where(sql`${table.eventId} IS NULL`),
    uniqueIndex("discounts_applied_event_user_code_key")
      .on(table.orgId, table.eventId, table.userId, table.discountCodeId)
      .where(sql`${table.eventId} IS NOT NULL`),
    check(
      "discounts_applied_event_or_legacy_year_check",
      sql`${table.eventId} IS NOT NULL OR ${table.year} IS NOT NULL`,
    ),
    pgPolicy("discounts_applied_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const scholarships = pgTable(
  "scholarships",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    eventId: uuid("event_id"),
    userId: uuid("user_id").notNull(),
    promoCode: text("promo_code").notNull(),
    discountAmount: numeric("discount_amount", { precision: 10, scale: 2 }).notNull(),
    reason: text(),
    status: scholarshipStatus().default("assigned").notNull(),
    year: integer(),
    usedAt: timestamp("used_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    discountCodeId: uuid("discount_code_id"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_scholarships_discount_code").using("btree", table.discountCodeId.asc().nullsLast().op("uuid_ops")),
    index("idx_scholarships_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_scholarships_promo_code").using("btree", table.promoCode.asc().nullsLast().op("text_ops")),
    index("idx_scholarships_status").using("btree", table.status.asc().nullsLast().op("enum_ops")),
    index("idx_scholarships_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    index("idx_scholarships_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    index("scholarships_org_event_idx").on(table.orgId, table.eventId),
    foreignKey({
      columns: [table.discountCodeId],
      foreignColumns: [discountCodes.id],
      name: "scholarships_discount_code_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "scholarships_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "scholarships_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.userId],
      foreignColumns: [eventParticipations.orgId, eventParticipations.eventId, eventParticipations.profileId],
      name: "scholarships_event_participant_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.discountCodeId],
      foreignColumns: [discountCodeEvents.orgId, discountCodeEvents.eventId, discountCodeEvents.discountCodeId],
      name: "scholarships_event_discount_eligibility_fkey",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "scholarships_user_id_fkey",
    }).onDelete("cascade"),
    uniqueIndex("scholarships_legacy_member_year_key")
      .on(table.orgId, table.userId, table.year)
      .where(sql`${table.eventId} IS NULL`),
    uniqueIndex("scholarships_event_member_key")
      .on(table.orgId, table.eventId, table.userId)
      .where(sql`${table.eventId} IS NOT NULL`),
    check("scholarships_event_or_legacy_year_check", sql`${table.eventId} IS NOT NULL OR ${table.year} IS NOT NULL`),
    pgPolicy("scholarships_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const pricingWindows = pgTable(
  "pricing_windows",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    eventId: uuid("event_id"),
    feeTierId: uuid("fee_tier_id").notNull(),
    name: text().notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true, mode: "string" }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true, mode: "string" }).notNull(),
    baseAmount: numeric("base_amount", { precision: 10, scale: 2 }).notNull(),
    minAmount: numeric("min_amount", { precision: 10, scale: 2 }),
    maxAmount: numeric("max_amount", { precision: 10, scale: 2 }),
    year: integer(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_pricing_windows_dates").using(
      "btree",
      table.year.asc().nullsLast(),
      table.startsAt.asc().nullsLast(),
      table.endsAt.asc().nullsLast(),
    ),
    index("idx_pricing_windows_fee_tier").using("btree", table.feeTierId.asc().nullsLast().op("uuid_ops")),
    index("idx_pricing_windows_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.feeTierId],
      foreignColumns: [feeTiers.id],
      name: "pricing_windows_fee_tier_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "pricing_windows_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId],
      foreignColumns: [events.orgId, events.id],
      name: "pricing_windows_event_same_org_fkey",
    }),
    foreignKey({
      columns: [table.orgId, table.eventId, table.feeTierId],
      foreignColumns: [feeTiers.orgId, feeTiers.eventId, feeTiers.id],
      name: "pricing_windows_org_event_fee_tier_fkey",
    }),
    check("pricing_windows_event_or_legacy_year_check", sql`${table.eventId} IS NOT NULL OR ${table.year} IS NOT NULL`),
    pgPolicy("pricing_windows_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

/** Verified provider refund inbox; server-only with org-scoped finance authorization. */
export const refundEvents = pgTable(
  "refund_events",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    givebutterRefundId: text("givebutter_refund_id").notNull(),
    givebutterTransactionId: text("givebutter_transaction_id").notNull(),
    amount: numeric({ precision: 10, scale: 2 }).notNull(),
    method: text(),
    reason: text(),
    status: text().notNull().default("succeeded"),
    refundedAt: timestamp("refunded_at", { withTimezone: true, mode: "string" }).notNull(),
    paymentId: uuid("payment_id"),
    linkedBy: uuid("linked_by"),
    linkedAt: timestamp("linked_at", { withTimezone: true, mode: "string" }),
    rawPayload: jsonb("raw_payload").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    unique("refund_events_org_provider_id_key").on(table.orgId, table.givebutterRefundId),
    index("refund_events_unmatched_idx").on(table.orgId, table.refundedAt).where(sql`${table.paymentId} IS NULL`),
    index("refund_events_payment_id_idx").on(table.paymentId).where(sql`${table.paymentId} IS NOT NULL`),
    index("refund_events_linked_by_idx").on(table.linkedBy).where(sql`${table.linkedBy} IS NOT NULL`),
    check("refund_events_amount_check", sql`${table.amount} >= 0`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "refund_events_org_id_fkey",
    }).onDelete("cascade"),
    // A deleted payment returns the refund to the unmatched inbox rather than losing it.
    foreignKey({
      columns: [table.paymentId],
      foreignColumns: [payments.id],
      name: "refund_events_payment_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.linkedBy],
      foreignColumns: [profiles.id],
      name: "refund_events_linked_by_fkey",
    }).onDelete("set null"),
  ],
).enableRLS();
