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
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { organizations } from "./organizations";
import { profiles } from "./profiles";

/**
 * Commitments domain tables — prefer `@playa-os/db/schema/commitments`.
 * See ADR-064.
 */

export const commitments = pgTable(
  "commitments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    name: text().notNull(),
    displayName: text("display_name").notNull(),
    description: text(),
    dataType: text("data_type").notNull(),
    minValue: integer("min_value"),
    maxValue: integer("max_value"),
    defaultValue: jsonb("default_value"),
    year: integer().notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("commitments_org_year_idx").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "commitments_org_id_fkey",
    }).onDelete("cascade"),
    unique("commitments_org_id_name_year_key").on(table.orgId, table.name, table.year),
    // Composite unique enables (id, org_id) FK targets on member_commitments to
    // enforce cross-org integrity at the DB level.
    unique("commitments_id_org_id_key").on(table.id, table.orgId),
    check("commitments_data_type_check", sql`data_type = ANY (ARRAY['integer'::text, 'boolean'::text])`),
    pgPolicy("commitments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const memberCommitments = pgTable(
  "member_commitments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    memberId: uuid("member_id").notNull(),
    commitmentId: uuid("commitment_id").notNull(),
    value: jsonb().notNull(),
    year: integer().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("member_commitments_member_idx").using(
      "btree",
      table.memberId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    index("member_commitments_org_idx").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_commitments_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.memberId],
      foreignColumns: [profiles.id],
      name: "member_commitments_member_id_fkey",
    }).onDelete("cascade"),
    // Composite FK targets commitments(id, org_id) so a member_commitment can
    // never reference a commitment from a different org.
    foreignKey({
      columns: [table.commitmentId, table.orgId],
      foreignColumns: [commitments.id, commitments.orgId],
      name: "member_commitments_commitment_id_org_id_fkey",
    }).onDelete("cascade"),
    unique("member_commitments_member_id_commitment_id_year_key").on(table.memberId, table.commitmentId, table.year),
    pgPolicy("member_commitments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const addOns = pgTable(
  "add_ons",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    name: text().notNull(),
    displayName: text("display_name").notNull(),
    description: text(),
    amount: numeric({ precision: 10, scale: 2 }),
    purchaseMethod: text("purchase_method").notNull(),
    externalRef: text("external_ref"),
    countsForTierEligibility: boolean("counts_for_tier_eligibility").default(false).notNull(),
    year: integer().notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("add_ons_org_year_idx").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "add_ons_org_id_fkey",
    }).onDelete("cascade"),
    unique("add_ons_org_id_name_year_key").on(table.orgId, table.name, table.year),
    // Composite unique enables (id, org_id) FK targets on member_add_ons to
    // enforce cross-org integrity at the DB level.
    unique("add_ons_id_org_id_key").on(table.id, table.orgId),
    check(
      "add_ons_purchase_method_check",
      sql`purchase_method = ANY (ARRAY['givebutter'::text, 'crowded'::text, 'none'::text])`,
    ),
    pgPolicy("add_ons_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const memberAddOns = pgTable(
  "member_add_ons",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    memberId: uuid("member_id").notNull(),
    addOnId: uuid("add_on_id").notNull(),
    status: text().notNull(),
    purchasedAt: timestamp("purchased_at", { withTimezone: true, mode: "string" }),
    refundedAt: timestamp("refunded_at", { withTimezone: true, mode: "string" }),
    externalTransactionRef: text("external_transaction_ref"),
    source: text().notNull(),
    attestedBy: uuid("attested_by"),
    year: integer().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("member_add_ons_member_idx").using(
      "btree",
      table.memberId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    index("member_add_ons_addon_idx").using(
      "btree",
      table.addOnId.asc().nullsLast().op("uuid_ops"),
      table.status.asc().nullsLast().op("text_ops"),
    ),
    index("member_add_ons_org_idx").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "member_add_ons_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.memberId],
      foreignColumns: [profiles.id],
      name: "member_add_ons_member_id_fkey",
    }).onDelete("cascade"),
    // Composite FK targets add_ons(id, org_id) so a member_add_on can never
    // reference an add-on from a different org.
    foreignKey({
      columns: [table.addOnId, table.orgId],
      foreignColumns: [addOns.id, addOns.orgId],
      name: "member_add_ons_add_on_id_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.attestedBy],
      foreignColumns: [profiles.id],
      name: "member_add_ons_attested_by_fkey",
    }),
    unique("member_add_ons_member_id_add_on_id_year_key").on(table.memberId, table.addOnId, table.year),
    check(
      "member_add_ons_status_check",
      sql`status = ANY (ARRAY['pending'::text, 'purchased'::text, 'refunded'::text])`,
    ),
    check("member_add_ons_source_check", sql`source = ANY (ARRAY['webhook'::text, 'admin_attestation'::text])`),
    pgPolicy("member_add_ons_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);
