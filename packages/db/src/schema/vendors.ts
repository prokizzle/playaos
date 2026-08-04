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

import { budgetCategory, paymentStatus, vendorServiceType } from "./enums";
import { organizations } from "./organizations";

/**
 * Vendors domain tables — prefer `@playa-os/db/schema/vendors`.
 * See ADR-064.
 */

export const vendors = pgTable(
  "vendors",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    serviceType: vendorServiceType("service_type").default("other").notNull(),
    contractUrl: text("contract_url"),
    notes: text(),
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    vendorType: text("vendor_type").default("contractor"),
    onPlayaAddress: text("on_playa_address"),
    website: text(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_vendors_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_vendors_service_type").using("btree", table.serviceType.asc().nullsLast().op("enum_ops")),
    index("idx_vendors_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "vendors_org_id_organizations_id_fk",
    }),
    pgPolicy("vendors_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check("vendors_vendor_type_check", sql`vendor_type = ANY (ARRAY['contractor'::text, 'on_playa'::text])`),
  ],
);

export const vendorQuotes = pgTable(
  "vendor_quotes",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    vendorId: uuid("vendor_id").notNull(),
    year: integer().notNull(),
    quoteAmount: numeric("quote_amount"),
    priorYearAmount: numeric("prior_year_amount"),
    deadline: date(),
    estimateReceived: boolean("estimate_received").default(false),
    emailSentAt: timestamp("email_sent_at", { withTimezone: true, mode: "string" }),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_vendor_quotes_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_vendor_quotes_vendor_id").using("btree", table.vendorId.asc().nullsLast().op("uuid_ops")),
    index("idx_vendor_quotes_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "vendor_quotes_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.vendorId],
      foreignColumns: [vendors.id],
      name: "vendor_quotes_vendor_id_fkey",
    }).onDelete("cascade"),
    unique("vendor_quotes_vendor_id_year_key").on(table.vendorId, table.year),
    pgPolicy("vendor_quotes_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const vendorPayments = pgTable(
  "vendor_payments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    vendorId: uuid("vendor_id").notNull(),
    amount: numeric({ precision: 10, scale: 2 }).notNull(),
    description: text(),
    dueDate: date("due_date"),
    paidDate: date("paid_date"),
    status: paymentStatus().default("pending").notNull(),
    invoiceUrl: text("invoice_url"),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_vendor_payments_due_date").using("btree", table.dueDate.asc().nullsLast().op("date_ops")),
    index("idx_vendor_payments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_vendor_payments_status").using("btree", table.status.asc().nullsLast().op("enum_ops")),
    index("idx_vendor_payments_vendor_id").using("btree", table.vendorId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "vendor_payments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.vendorId],
      foreignColumns: [vendors.id],
      name: "vendor_payments_vendor_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("vendor_payments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const budgetItems = pgTable(
  "budget_items",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    category: budgetCategory().default("other").notNull(),
    description: text().notNull(),
    estimatedAmount: numeric("estimated_amount", { precision: 10, scale: 2 }).default("0").notNull(),
    actualAmount: numeric("actual_amount", { precision: 10, scale: 2 }),
    vendorId: uuid("vendor_id"),
    notes: text(),
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_budget_items_category").using("btree", table.category.asc().nullsLast().op("enum_ops")),
    index("idx_budget_items_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_budget_items_vendor").using("btree", table.vendorId.asc().nullsLast().op("uuid_ops")),
    index("idx_budget_items_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "budget_items_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.vendorId],
      foreignColumns: [vendors.id],
      name: "budget_items_vendor_id_fkey",
    }).onDelete("set null"),
    pgPolicy("budget_items_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);
