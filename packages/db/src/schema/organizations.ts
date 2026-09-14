import { sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { authUsers } from "./auth";
import { communities } from "./communities";

export const organizations = pgTable(
  "organizations",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    name: text().notNull(),
    slug: text().notNull(),
    settings: jsonb().default({}),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    preset: text(),
    customDomain: text("custom_domain"),
    /** Non-null only after Vercel verifies DNS/SSL for customDomain (ADR-090). */
    customDomainVerifiedAt: timestamp("custom_domain_verified_at", { withTimezone: true, mode: "string" }),
    features: jsonb().default({}),
    plan: text().default("free"),
    planExpiresAt: timestamp("plan_expires_at", { withTimezone: true, mode: "string" }),
    ownerSupabaseUserId: uuid("owner_supabase_user_id"),
    onboardingDismissed: boolean("onboarding_dismissed").default(false),
    logoUrl: text("logo_url"),
    heroUrl: text("hero_url"),
    tagline: text(),
    description: text(),
    contactEmail: text("contact_email"),
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    // `created` time of the last Stripe event applied to this org's plan — the
    // monotonic guard against re-applying a redelivered older event (PLA-888).
    lastStripeEventAt: timestamp("last_stripe_event_at", { withTimezone: true, mode: "string" }),
    crowdedOrgId: text("crowded_org_id"),
    crowdedChapterId: text("crowded_chapter_id"),
    financialProvider: text("financial_provider"),
    crowdedStatus: text("crowded_status"),
    authLogoUrl: text("auth_logo_url"),
    authPrimaryColor: text("auth_primary_color"),
    authLegalCopy: text("auth_legal_copy"),
    authCustomDomain: text("auth_custom_domain"),
    /** Non-null only after Vercel verifies DNS/SSL for authCustomDomain (ADR-090). */
    authCustomDomainVerifiedAt: timestamp("auth_custom_domain_verified_at", {
      withTimezone: true,
      mode: "string",
    }),
    authShowPoweredBy: boolean("auth_show_powered_by").default(true).notNull(),
    minMemberShifts: integer("min_member_shifts").default(0).notNull(),
    // PLA-851: public camp directory opt-in + browse grouping.
    publicProfileEnabled: boolean("public_profile_enabled").default(false).notNull(),
    communityId: uuid("community_id"),
  },
  (table) => [
    uniqueIndex("organizations_custom_domain_key").using("btree", table.customDomain.asc().nullsLast().op("text_ops")),
    index("organizations_owner_supabase_user_id_idx")
      .using("btree", table.ownerSupabaseUserId.asc().nullsLast().op("uuid_ops"))
      .where(sql`(owner_supabase_user_id IS NOT NULL)`),
    foreignKey({
      columns: [table.ownerSupabaseUserId],
      foreignColumns: [authUsers.id],
      name: "organizations_owner_supabase_user_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.communityId],
      foreignColumns: [communities.id],
      name: "organizations_community_id_fkey",
    }).onDelete("set null"),
    uniqueIndex("organizations_slug_key").using("btree", table.slug.asc().nullsLast().op("text_ops")),
    unique("organizations_auth_custom_domain_key").on(table.authCustomDomain),
    unique("organizations_crowded_chapter_id_key").on(table.crowdedChapterId),
  ],
);
