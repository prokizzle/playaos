import { type SQL, sql } from "drizzle-orm";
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
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { citext } from "./citext";
import { documents } from "./documents";
import {
  bikeOwnership,
  budgetCategory,
  inventoryCategory,
  inventoryCondition,
  inventoryUsageCategory,
  paymentStatus,
  taskPhase,
  taskPriority,
  taskStatus,
  taskTeam,
  vendorServiceType,
} from "./enums";
import { globalAccounts } from "./listings";
import { organizations } from "./organizations";
import { feeTiers } from "./payments";
import { profiles } from "./profiles";
import { tsvector } from "./tsvector";

export { adminTeamMembers, adminTeams } from "./admin-teams";
export {
  applicationAuditLogs,
  applicationMessages,
  applicationNotes,
  applicationScores,
  applications,
} from "./applications";
export { authSchema, authUsers } from "./auth";
export { bikeInventory, bikeRentals, bikeTypes } from "./bikes";
export { campSettings, campYears, importantDates, memberCampYears } from "./camp-years";
export { checklistCategories, checklistItems, memberChecklistProgress, memberCustomChecklistItems } from "./checklists";
export { addOns, commitments, memberAddOns, memberCommitments } from "./commitments";
export { communities } from "./communities";
export { documentReminders, documentSignatures, documents, waiverTemplates } from "./documents";
export {
  circuitBreakerState,
  emailBroadcastRecipients,
  emailBroadcasts,
  emailLogs,
  emailRetries,
  emailTemplates,
  suppressedAddresses,
} from "./email";
export * from "./enums";
export {
  availabilityOverrides,
  bookingLinks,
  interviewBookings,
  interviewBookingTokens,
  interviewerAvailability,
  interviewers,
} from "./interviews";
export { inventoryAuditLogs, inventoryItems, inventoryLocations, inventoryTransactions } from "./inventory";
export { kitchenDailyNotes, menuIngredients, menuItems } from "./kitchen";
export { globalAccounts, listingFlags, listingImages, listingReplies, listings, platformStaff } from "./listings";
export { meetingDateOptions, meetingRsvps, meetings } from "./meetings";
export { memberGroupMembers, memberGroups, memberTagAssignments, memberTags } from "./member-tags-groups";
export {
  apiKeys,
  exchangeCodes,
  oauthClients,
  publicApiKeys,
  rateLimits,
  refreshTokens,
  securityEvents,
} from "./oauth-security";
export { organizations } from "./organizations";
export {
  containers,
  memberCustomPackingItems,
  memberPackingItems,
  packingCatalogItems,
  packingCatalogVotes,
  packingListCategories,
  packingListItems,
  personalItems,
} from "./packing";
export {
  discountCodes,
  discountsApplied,
  duesCollections,
  duesPayments,
  feeAssignments,
  feeTiers,
  payments,
  pricingWindows,
  scholarships,
} from "./payments";
export { profiles } from "./profiles";
export { deviceTokens, notificationLog, pushLogs, pushQueue, pushSettings } from "./push";
export { shelterAssignments, shelters } from "./shelters";
export { shiftSignups, shifts, shiftTypes } from "./shifts";
export { taskComments, tasks } from "./tasks";
export { budgetItems, vendorPayments, vendorQuotes, vendors } from "./vendors";
export * from "./views";
export {
  givebutterIntegrations,
  givebutterTierMappings,
  givebutterWidgets,
  orgIntegrations,
  outboundWebhookDeliveries,
  outboundWebhookEndpoints,
  webhookLogs,
} from "./webhooks-integrations";

// PLA-841: platform identity, mirroring auth.users 1:1 (id = auth.users.id).
// The DB enforces `id references auth.users(id) on delete cascade` (see the
// migration); that cross-schema FK is intentionally not modeled here, matching
// how the codebase keeps auth.users out of the Drizzle relation graph. Distinct
// from `profiles` (per-org membership/roles); a gift-layer user has a
// global_accounts row and zero profiles.

// M4 public marketplace (ported from camp-list). Owner = a global_accounts row
// (gift-layer identity). FTS via a generated tsvector column. See ADR-044.

// PlayaOS internal staff who moderate the cross-camp public marketplace (PLA-869). Membership (by
// Supabase auth user id) is the platform-staff gate. Server-only: RLS on, no policies — only the
// privileged server client reads it.

// M6.5 personal API keys — pk_user_* Bearer tokens for CLI/agent access.
// The hashed token is stored; the raw key is shown once on creation.

// M6.6 packing catalog (crowdsourced) + per-user votes (Product Hunt style).
// M6.7 personal packing: items + containers, both RLS-scoped to supabase_user_id.

export const referrals = pgTable(
  "referrals",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    referrerId: uuid("referrer_id").notNull(),
    referredEmail: text("referred_email").notNull(),
    referredName: text("referred_name"),
    status: text().default("pending").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_referrals_org_created_at").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.createdAt.desc().nullsFirst().op("timestamptz_ops"),
    ),
    index("idx_referrals_referrer").using("btree", table.referrerId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.referrerId],
      foreignColumns: [profiles.id],
      name: "referrals_referrer_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "referrals_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    pgPolicy("referrals_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const adminGoogleTokens = pgTable(
  "admin_google_tokens",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    accessToken: text("access_token").notNull(),
    refreshToken: text("refresh_token").notNull(),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true, mode: "string" }).notNull(),
    grantedScopes: text("granted_scopes").array().default([""]).notNull(),
    credentialsVaultId: uuid("credentials_vault_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_admin_google_tokens_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_admin_google_tokens_user_id").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "admin_google_tokens_org_id_organizations_id_fk",
    }),
    unique("admin_google_tokens_user_id_key").on(table.userId),
    pgPolicy("admin_google_tokens_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const orgGoogleConnections = pgTable(
  "org_google_connections",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    accessToken: text("access_token").notNull(),
    refreshToken: text("refresh_token").notNull(),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true, mode: "string" }).notNull(),
    grantedScopes: text("granted_scopes").array().default([]).notNull(),
    credentialsVaultId: uuid("credentials_vault_id"),
    connectedByUserId: uuid("connected_by_user_id"),
    calendarId: text("calendar_id"),
    calendarName: text("calendar_name"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("org_google_connections_org_id_idx").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "org_google_connections_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    unique("org_google_connections_org_id_key").on(table.orgId),
    pgPolicy("org_google_connections_all_admin", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = org_google_connections.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = org_google_connections.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
    }),
  ],
);

export const accountMergeLogs = pgTable(
  "account_merge_logs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    primaryProfileId: uuid("primary_profile_id").notNull(),
    // Nullable: the merged-away account may have had no address (ADR-060).
    mergedProfileEmail: text("merged_profile_email"),
    mergedAuthProvider: text("merged_auth_provider"),
    mergedBy: uuid("merged_by"),
    mergedAt: timestamp("merged_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    details: jsonb(),
  },
  (table) => [
    index("idx_account_merge_logs_primary_profile").using(
      "btree",
      table.primaryProfileId.asc().nullsLast().op("uuid_ops"),
    ),
    foreignKey({
      columns: [table.mergedBy],
      foreignColumns: [profiles.id],
      name: "account_merge_logs_merged_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "account_merge_logs_org_id_fkey",
    }),
    foreignKey({
      columns: [table.primaryProfileId],
      foreignColumns: [profiles.id],
      name: "account_merge_logs_primary_profile_id_fkey",
    }),
    pgPolicy("Admins can insert merge logs", {
      as: "permissive",
      for: "insert",
      to: ["public"],
      withCheck: sql`((org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
    }),
    pgPolicy("Admins can read merge logs", { as: "permissive", for: "select", to: ["public"] }),
  ],
);

export const checkinLog = pgTable(
  "checkin_log",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    checkedOutAt: timestamp("checked_out_at", { withTimezone: true, mode: "string" }),
    type: text(),
    notes: text(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_checkin_log_checked_in_at").using("btree", table.checkedInAt.asc().nullsLast().op("timestamptz_ops")),
    index("idx_checkin_log_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_checkin_log_presence")
      .using("btree", table.checkedInAt.asc().nullsLast().op("timestamptz_ops"))
      .where(sql`(checked_out_at IS NULL)`),
    index("idx_checkin_log_user_id").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "checkin_log_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "checkin_log_user_id_fkey",
    }),
    pgPolicy("checkin_log_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "checkin_log_type_check",
      sql`type = ANY (ARRAY['placement'::text, 'donation'::text, 'lnt'::text, 'general'::text])`,
    ),
  ],
);

export const dismissedDuplicates = pgTable(
  "dismissed_duplicates",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    profileIdA: uuid("profile_id_a").notNull(),
    profileIdB: uuid("profile_id_b").notNull(),
    dismissedBy: uuid("dismissed_by"),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("dismissed_duplicates_pair_unique").using(
      "btree",
      sql`LEAST(profile_id_a, profile_id_b)`,
      sql`GREATEST(profile_id_a, profile_id_b)`,
    ),
    foreignKey({
      columns: [table.dismissedBy],
      foreignColumns: [profiles.id],
      name: "dismissed_duplicates_dismissed_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "dismissed_duplicates_org_id_fkey",
    }),
    pgPolicy("Admins can read dismissed duplicates", {
      as: "permissive",
      for: "select",
      to: ["public"],
      using: sql`((org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
    }),
    pgPolicy("Admins can insert dismissed duplicates", { as: "permissive", for: "insert", to: ["public"] }),
    pgPolicy("Admins can delete dismissed duplicates", { as: "permissive", for: "delete", to: ["public"] }),
  ],
);

export const orgAbilities = pgTable(
  "org_abilities",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    role: text().notNull(),
    action: text().notNull(),
    subject: text().notNull(),
    conditions: jsonb(),
    inverted: boolean().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    index("idx_org_abilities_org_role").using(
      "btree",
      table.orgId.asc().nullsLast().op("text_ops"),
      table.role.asc().nullsLast().op("text_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "org_abilities_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    pgPolicy("org_abilities_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const orgContent = pgTable(
  "org_content",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    key: text().notNull(),
    valueText: text("value_text"),
    valueRich: jsonb("value_rich"),
    updatedBy: uuid("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    index("idx_org_content_updated_by").using("btree", table.updatedBy.asc().nullsLast().op("uuid_ops")),
    uniqueIndex("org_content_org_id_key_key").using(
      "btree",
      table.orgId.asc().nullsLast().op("text_ops"),
      table.key.asc().nullsLast().op("text_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "org_content_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.updatedBy],
      foreignColumns: [profiles.id],
      name: "org_content_updated_by_profiles_id_fk",
    }).onDelete("set null"),
    pgPolicy("org_content_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const phoneVerifications = pgTable(
  "phone_verifications",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    phoneNumber: text("phone_number").notNull(),
    countryCode: text("country_code").default("+1"),
    otpCode: text("otp_code"),
    otpExpiresAt: timestamp("otp_expires_at", { withTimezone: true, mode: "string" }),
    verifiedAt: timestamp("verified_at", { withTimezone: true, mode: "string" }),
    verificationAttempts: integer("verification_attempts").default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_phone_verifications_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_phone_verifications_phone").using("btree", table.phoneNumber.asc().nullsLast().op("text_ops")),
    index("idx_phone_verifications_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "phone_verifications_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "phone_verifications_user_id_fkey",
    }).onDelete("cascade"),
    unique("phone_verifications_user_id_key").on(table.userId),
    pgPolicy("phone_verifications_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const playaResources = pgTable(
  "playa_resources",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    title: text().notNull(),
    summary: text(),
    externalUrl: text("external_url"),
    icon: text(),
    category: text().notNull(),
    firstTimerOnly: boolean("first_timer_only").default(false),
    sortOrder: integer("sort_order").default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_playa_resources_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "playa_resources_org_id_organizations_id_fk",
    }),
    pgPolicy("playa_resources_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "playa_resources_category_check",
      sql`category = ANY (ARRAY['principles'::text, 'guides'::text, 'tips'::text, 'newbie'::text])`,
    ),
  ],
);

export const profileEditLogs = pgTable(
  "profile_edit_logs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    profileId: uuid("profile_id").notNull(),
    editorUserId: uuid("editor_user_id").notNull(),
    changes: jsonb().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_profile_edit_logs_editor").using("btree", table.editorUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_profile_edit_logs_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_profile_edit_logs_profile").using(
      "btree",
      table.profileId.asc().nullsLast().op("timestamptz_ops"),
      table.createdAt.desc().nullsFirst().op("uuid_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "profile_edit_logs_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.profileId],
      foreignColumns: [profiles.id],
      name: "profile_edit_logs_profile_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("profile_edit_logs_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const sapAllocations = pgTable(
  "sap_allocations",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    totalAllocated: integer("total_allocated").default(0).notNull(),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_sap_allocations_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "sap_allocations_org_id_organizations_id_fk",
    }),
    unique("sap_allocations_year_key").on(table.year),
    pgPolicy("sap_allocations_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const sapAssignments = pgTable(
  "sap_assignments",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid("user_id").notNull(),
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    vehicleDescription: text("vehicle_description"),
    licensePlate: text("license_plate"),
    arrivalDate: date("arrival_date"),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    sapNumber: text("sap_number"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_sap_assignments_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    uniqueIndex("idx_sap_assignments_sap_number")
      .using("btree", table.sapNumber.asc().nullsLast().op("text_ops"))
      .where(sql`(sap_number IS NOT NULL)`),
    index("idx_sap_assignments_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
    index("idx_sap_assignments_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "sap_assignments_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [profiles.id],
      name: "sap_assignments_user_id_fkey",
    }).onDelete("cascade"),
    unique("sap_assignments_user_id_year_key").on(table.userId, table.year),
    pgPolicy("sap_assignments_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const sapDayAllocations = pgTable(
  "sap_day_allocations",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    year: integer().default(sql`EXTRACT(year FROM CURRENT_DATE)`).notNull(),
    accessDate: date("access_date").notNull(),
    slotsAvailable: integer("slots_available").default(0).notNull(),
    notes: text(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    index("idx_sap_day_allocations_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_sap_day_allocations_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "sap_day_allocations_org_id_organizations_id_fk",
    }),
    unique("sap_day_allocations_year_access_date_key").on(table.year, table.accessDate),
    pgPolicy("sap_day_allocations_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const appConfig = pgTable(
  "app_config",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    campGoogleCalendarId: text("camp_google_calendar_id"),
    campGoogleCalendarName: text("camp_google_calendar_name"),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "app_config_org_id_fkey",
    }).onDelete("cascade"),
    unique("app_config_org_id_unique").on(table.orgId),
    pgPolicy("app_config_insert", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = app_config.org_id) AND (p.role = 'super_admin'::text)))))`,
    }),
    pgPolicy("app_config_update", { as: "permissive", for: "update", to: ["authenticated"] }),
    pgPolicy("app_config_select", { as: "permissive", for: "select", to: ["authenticated"] }),
  ],
);

// PLA-852: regional/theme grouping above orgs — the public camp directory's
// browse axis. Public reference data.

// Legacy camp configuration table. The nullable org_id preserves compatibility
// with older global rows while allowing newer writes to remain org-scoped.
export const campServices = pgTable("camp_services", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  orgId: uuid("org_id"),
  slug: text().notNull(),
  name: text().notNull(),
  description: text(),
  sortOrder: integer("sort_order").default(0).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  hasShifts: boolean("has_shifts").default(false).notNull(),
  hasInventory: boolean("has_inventory").default(false).notNull(),
  hasPlanning: boolean("has_planning").default(false).notNull(),
  hasTasks: boolean("has_tasks").default(false).notNull(),
  navLabel: text("nav_label"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
});

export const orgConfigs = pgTable(
  "org_configs",
  {
    orgId: uuid("org_id").primaryKey().notNull(),
    planTier: text("plan_tier"),
    featureFlags: jsonb("feature_flags").default({}).notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "org_configs_org_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("org_configs_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
    check(
      "org_configs_feature_flags_schema",
      sql`jsonschema_validation_errors('{"type":"object","additionalProperties":{"type":"boolean"}}'::json, (feature_flags)::json) = '{}'::text[]`,
    ),
  ],
);

export const campKeys = pgTable(
  "camp_keys",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    key: text().notNull(),
    name: text().default("Default").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
    allowedEmbedOrigins: text("allowed_embed_origins").array(),
  },
  (table) => [
    index("idx_camp_keys_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    uniqueIndex("idx_camp_keys_key").using("btree", table.key.asc().nullsLast().op("text_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "camp_keys_org_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("camp_keys_admin_read", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);

export const pageBlocks = pgTable(
  "page_blocks",
  {
    pageId: text("page_id").primaryKey().notNull(),
    orgId: uuid("org_id"),
    blocks: jsonb().default([]).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedBy: uuid("updated_by"),
  },
  (table) => [
    index("page_blocks_org_id_idx")
      .using("btree", table.orgId.asc().nullsLast().op("uuid_ops"))
      .where(sql`(org_id IS NOT NULL)`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "page_blocks_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.updatedBy],
      foreignColumns: [profiles.id],
      name: "page_blocks_updated_by_fkey",
    }).onDelete("set null"),
    pgPolicy("page_blocks_read_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`((org_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = page_blocks.org_id)))))`,
    }),
    pgPolicy("page_blocks_read_global", { as: "permissive", for: "select", to: ["public"] }),
    check(
      "page_blocks_global_or_scoped",
      sql`((org_id IS NULL) AND (page_id !~ '/'::text) AND (length(page_id) > 0)) OR ((org_id IS NOT NULL) AND (page_id ~~ ((org_id)::text || '/%'::text)) AND (length(page_id) > (length((org_id)::text) + 1)))`,
    ),
  ],
);

// PLA-675 / PLA-674: tier eligibility engine (slice 1) — admin-configurable
// commitments + add-ons that gate which fee tiers a member can pick.
// `fee_tiers.eligibility_rules` (above) references rows here by id/name.

// PLA-836 (migration 207a): source→target id map for the migration execute engine — re-run
// idempotency + cross-run FK resolution. Hand-added; a future `db:pull` will regenerate it.
export const migrationIdMap = pgTable(
  "migration_id_map",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    sourceTable: text("source_table").notNull(),
    sourceUuid: text("source_uuid").notNull(),
    targetId: uuid("target_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("migration_id_map_org_source_table_idx").using(
      "btree",
      table.orgId.asc().nullsLast().op("uuid_ops"),
      table.sourceTable.asc().nullsLast().op("text_ops"),
    ),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "migration_id_map_org_id_fkey",
    }).onDelete("cascade"),
    unique("migration_id_map_org_source_unique").on(table.orgId, table.sourceTable, table.sourceUuid),
  ],
);

// ─── Burning Man public reference data (PLA-989 / ADR-063) ───────────────────
// Global, NOT tenant-scoped: no org_id. Mirrors the Burning Man Public API so MCP and
// the portal can serve from Postgres instead of a per-request live fetch.

export const bmCamps = pgTable(
  "bm_camps",
  {
    uid: text().notNull(),
    year: integer().notNull(),
    name: text().notNull(),
    description: text(),
    hometown: text(),
    landmark: text(),
    url: text(),
    contactEmail: text("contact_email"),
    acceptingCampers: boolean("accepting_campers").default(false).notNull(),
    location: jsonb(),
    locationString: text("location_string"),
    images: jsonb(),
    claimedByOrgId: uuid("claimed_by_org_id"),
    syncedAt: timestamp("synced_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', coalesce(name, '')), 'A') || setweight(to_tsvector('english', coalesce(description, '')), 'B') || setweight(to_tsvector('english', coalesce(hometown, '')), 'C')`,
    ),
  },
  (table) => [
    index("idx_bm_camps_accepting")
      .using("btree", table.year.asc().nullsLast().op("int4_ops"))
      .where(sql`accepting_campers`),
    index("idx_bm_camps_search").using("gin", table.year, table.searchVector),
    index("idx_bm_camps_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    foreignKey({
      columns: [table.claimedByOrgId],
      foreignColumns: [organizations.id],
      name: "bm_camps_claimed_by_org_id_fkey",
    }).onDelete("set null"),
    primaryKey({ columns: [table.uid, table.year], name: "bm_camps_pkey" }),
    pgPolicy("bm_camps_select", { as: "permissive", for: "select", to: ["public"], using: sql`true` }),
  ],
);

export const bmArt = pgTable(
  "bm_art",
  {
    uid: text().notNull(),
    year: integer().notNull(),
    name: text().notNull(),
    artist: text(),
    description: text(),
    hometown: text(),
    category: text(),
    program: text(),
    url: text(),
    contactEmail: text("contact_email"),
    donationLink: text("donation_link"),
    location: jsonb(),
    locationString: text("location_string"),
    images: jsonb(),
    guidedTours: boolean("guided_tours").default(false).notNull(),
    selfGuidedTourMap: boolean("self_guided_tour_map").default(false).notNull(),
    needsVolunteers: boolean("needs_volunteers").default(false).notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', coalesce(name, '')), 'A') || setweight(to_tsvector('english', coalesce(artist, '')), 'B') || setweight(to_tsvector('english', coalesce(description, '')), 'C')`,
    ),
  },
  (table) => [
    index("idx_bm_art_search").using("gin", table.year, table.searchVector),
    index("idx_bm_art_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    primaryKey({ columns: [table.uid, table.year], name: "bm_art_pkey" }),
    pgPolicy("bm_art_select", { as: "permissive", for: "select", to: ["public"], using: sql`true` }),
  ],
);

export const bmEvents = pgTable(
  "bm_events",
  {
    uid: text().notNull(),
    year: integer().notNull(),
    eventId: integer("event_id"),
    title: text().notNull(),
    slug: text(),
    description: text(),
    printDescription: text("print_description"),
    eventType: jsonb("event_type"),
    occurrenceSet: jsonb("occurrence_set").default([]).notNull(),
    allDay: boolean("all_day").default(false).notNull(),
    checkLocation: boolean("check_location").default(false).notNull(),
    otherLocation: text("other_location"),
    url: text(),
    contact: text(),
    hostedByCampUid: text("hosted_by_camp_uid"),
    locatedAtArtUid: text("located_at_art_uid"),
    syncedAt: timestamp("synced_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(description, '')), 'B') || setweight(to_tsvector('english', coalesce(print_description, '')), 'C')`,
    ),
  },
  (table) => [
    index("idx_bm_events_art").using(
      "btree",
      table.locatedAtArtUid.asc().nullsLast().op("text_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    index("idx_bm_events_camp").using(
      "btree",
      table.hostedByCampUid.asc().nullsLast().op("text_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
    ),
    index("idx_bm_events_search").using("gin", table.year, table.searchVector),
    index("idx_bm_events_year").using("btree", table.year.asc().nullsLast().op("int4_ops")),
    primaryKey({ columns: [table.uid, table.year], name: "bm_events_pkey" }),
    pgPolicy("bm_events_select", { as: "permissive", for: "select", to: ["public"], using: sql`true` }),
  ],
);

export const bmSyncRuns = pgTable(
  "bm_sync_runs",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    resource: text().notNull(),
    year: integer().notNull(),
    status: text().default("running").notNull(),
    rowsUpserted: integer("rows_upserted"),
    httpStatus: integer("http_status"),
    error: text(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    index("idx_bm_sync_runs_latest").using(
      "btree",
      table.resource.asc().nullsLast().op("text_ops"),
      table.year.asc().nullsLast().op("int4_ops"),
      table.startedAt.desc().nullsFirst().op("timestamptz_ops"),
    ),
    check("bm_sync_runs_resource_check", sql`resource = ANY (ARRAY['camp'::text, 'art'::text, 'event'::text])`),
    check("bm_sync_runs_status_check", sql`status = ANY (ARRAY['running'::text, 'success'::text, 'failed'::text])`),
  ],
);
