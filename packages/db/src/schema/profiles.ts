import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { citext } from "./citext";
import { organizations } from "./organizations";

export const profiles = pgTable(
  "profiles",
  {
    id: uuid().primaryKey().notNull(),
    // Nullable: a roster member may have no address on file (ADR-060). Never unique.
    email: citext("email"),
    phone: text(),
    emergencyContact: text("emergency_contact"),
    birthday: date(),
    profilePhotoPath: text("profile_photo_path"),
    profilePhotoOriginalPath: text("profile_photo_original_path"),
    role: text().default("applicant"),
    status: text().default("registered"),
    yearJoined: integer("year_joined"),
    referralCode: varchar("referral_code", { length: 12 }).notNull(),
    dietaryRestrictions: text("dietary_restrictions").array(),
    hasEpipen: boolean("has_epipen").default(false),
    tshirtSize: text("tshirt_size"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    // Empty array — never `.default([""])` (renders as `{""}`, a one-element array of
    // empty string). admin_roles length > 0 was once treated as "has admin sub-role".
    shiftCapabilities: text("shift_capabilities").array().default(sql`ARRAY[]::text[]`),
    adminRoles: text("admin_roles").array().default(sql`ARRAY[]::text[]`),
    emergencyContactName: text("emergency_contact_name"),
    emergencyContactRelationship: text("emergency_contact_relationship"),
    emergencyContactPhone: text("emergency_contact_phone"),
    bio: text(),
    is747Alumni: boolean("is_747_alumni").default(false),
    isDeveloper: boolean("is_developer").default(false),
    referredByUserId: uuid("referred_by_user_id"),
    playaName: text("playa_name"),
    homeCity: text("home_city"),
    socialMedia: jsonb("social_media"),
    showSocialsInDirectory: boolean("show_socials_in_directory").default(false),
    emailMarketingOptIn: boolean("email_marketing_opt_in").default(false),
    smsOptIn: boolean("sms_opt_in").default(false),
    whatsappOptIn: boolean("whatsapp_opt_in").default(false),
    marketingOptInAt: timestamp("marketing_opt_in_at", { withTimezone: true, mode: "string" }),
    marketingOptOutAt: timestamp("marketing_opt_out_at", { withTimezone: true, mode: "string" }),
    adminNotificationPrefs: jsonb("admin_notification_prefs").default({}),
    whatsappJoinedAt: timestamp("whatsapp_joined_at", { withTimezone: true, mode: "string" }),
    meownualAcknowledgedAt: timestamp("meownual_acknowledged_at", { withTimezone: true, mode: "string" }),
    bikeRentalInterest: boolean("bike_rental_interest"),
    selectedDuesTier: text("selected_dues_tier"),
    otherAllergies: text("other_allergies"),
    teamInterests: text("team_interests").array().default(sql`ARRAY[]::text[]`),
    firstName: text("first_name").default("").notNull(),
    lastName: text("last_name").default("").notNull(),
    name: text().generatedAlwaysAs(sql`
CASE
    WHEN (last_name = ''::text) THEN first_name
    ELSE ((first_name || ' '::text) || last_name)
END`),
    invitedAt: timestamp("invited_at", { withTimezone: true, mode: "string" }),
    notificationsLastSeenAt: timestamp("notifications_last_seen_at", { withTimezone: true, mode: "string" }),
    directoryNameDisplay: text("directory_name_display").default("name").notNull(),
    pushNotificationPrefs: jsonb("push_notification_prefs").default({
      event_updates: true,
      shift_reminders: true,
      document_requests: true,
      payment_reminders: true,
      camp_announcements: true,
    }),
    burningManBefore: boolean("burning_man_before"),
    customFields: jsonb("custom_fields").default({}),
    orgId: uuid("org_id").notNull(),
    supabaseUserId: uuid("supabase_user_id"),
    onboardingPasswordDone: boolean("onboarding_password_done").default(false).notNull(),
    isTestAccount: boolean("is_test_account").default(false).notNull(),
    crowdedContactId: text("crowded_contact_id"),
    crowdedSyncPending: boolean("crowded_sync_pending").default(false),
  },
  (table) => [
    index("idx_profiles_admin_roles").using("gin", table.adminRoles.asc().nullsLast().op("array_ops")),
    index("idx_profiles_email").using("btree", table.email.asc().nullsLast().op("citext_ops")),
    index("idx_profiles_first_name").using("btree", table.firstName.asc().nullsLast().op("text_ops")),
    index("idx_profiles_is_developer")
      .using("btree", table.isDeveloper.asc().nullsLast().op("bool_ops"))
      .where(sql`(is_developer = true)`),
    index("idx_profiles_last_name").using("btree", table.lastName.asc().nullsLast().op("text_ops")),
    index("idx_profiles_name_trgm").using("gin", sql`lower(immutable_unaccent(name))`),
    index("idx_profiles_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    index("idx_profiles_referred_by").using("btree", table.referredByUserId.asc().nullsLast().op("uuid_ops")),
    index("idx_profiles_role").using("btree", table.role.asc().nullsLast().op("text_ops")),
    index("idx_profiles_shift_capabilities").using("gin", table.shiftCapabilities.asc().nullsLast().op("array_ops")),
    index("idx_profiles_status").using("btree", table.status.asc().nullsLast().op("text_ops")),
    // PLA-343: org-leading composite for member list (status + recency). No .op().
    index("idx_profiles_org_status_created_at").using(
      "btree",
      table.orgId.asc().nullsLast(),
      table.status.asc().nullsLast(),
      table.createdAt.desc().nullsFirst(),
    ),
    uniqueIndex("profiles_supabase_user_id_org_id_key")
      .using(
        "btree",
        table.supabaseUserId.asc().nullsLast().op("uuid_ops"),
        table.orgId.asc().nullsLast().op("uuid_ops"),
      )
      .where(sql`(supabase_user_id IS NOT NULL)`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "profiles_org_id_organizations_id_fk",
    }),
    foreignKey({
      columns: [table.referredByUserId],
      foreignColumns: [table.id],
      name: "profiles_referred_by_user_id_fkey",
    }).onDelete("set null"),
    unique("profiles_referral_code_key").on(table.referralCode),
    unique("profiles_org_id_id_key").on(table.orgId, table.id),
    pgPolicy("profiles_delete", {
      as: "permissive",
      for: "delete",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (supabase_user_id = current_supabase_user_id()))`,
    }),
    pgPolicy("profiles_update", { as: "permissive", for: "update", to: ["authenticated"] }),
    pgPolicy("profiles_insert", { as: "permissive", for: "insert", to: ["authenticated"] }),
    pgPolicy("profiles_select", { as: "permissive", for: "select", to: ["authenticated"] }),
    check(
      "profiles_directory_name_display_check",
      sql`directory_name_display = ANY (ARRAY['name'::text, 'playa_name'::text, 'both'::text])`,
    ),
    check(
      "profiles_role_check",
      sql`role = ANY (ARRAY['applicant'::text, 'member'::text, 'admin'::text, 'super_admin'::text])`,
    ),
    check(
      "profiles_selected_dues_tier_check",
      sql`selected_dues_tier = ANY (ARRAY['base'::text, 'standard'::text, 'supporter'::text, 'patron'::text])`,
    ),
    check(
      "profiles_status_check",
      sql`status = ANY (ARRAY['registered'::text, 'pending'::text, 'invite_sent'::text, 'interview_scheduled'::text, 'interviewed'::text, 'approved'::text, 'waitlisted'::text, 'active'::text, 'rejected'::text, 'inactive'::text])`,
    ),
  ],
);
