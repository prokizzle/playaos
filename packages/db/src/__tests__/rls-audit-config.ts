/**
 * PlayaOS configuration for the `@prokizzle/pg-rls-snapshot` audit (ADR-082, ADR-140).
 *
 * The library knows the generic rules (RLS on, a policy exists, browser-reachable policies are
 * scoped, admin-only tables guard SELECT, realtime tables have a scoped read, no stale
 * exemption). This file holds what is specific to PlayaOS: the guard helpers our policies call
 * and the tables exempted from each rule, with the reason for each exemption.
 */

import type { AuditConfig } from "@prokizzle/pg-rls-snapshot";

/**
 * Org-scoped guards. `current_is_org_admin(org_id)` and `current_profile_ids_in_org(org_id)` are
 * org-scoped by construction: the row's own org_id is the argument, so the check cannot match a
 * profile from another camp (ADR-061).
 */
export const ORG_GUARDS = [
  "current_org_id\\s*\\(\\)",
  "current_is_org_admin\\s*\\(",
  "current_profile_ids_in_org\\s*\\(",
];

/**
 * User-scoped guards, keyed on the session's `sub`.
 *
 * `current_profile_ids_in_org()` counts: it is a SECURITY DEFINER resolver that derives entirely
 * from `current_supabase_user_id()` and can only return the calling user's own profile ids
 * (PLA-978). It exists because RLS applies inside a policy's subqueries — a plain
 * `SELECT ... FROM profiles` in a policy is itself filtered by `profiles_select`, which is
 * org-claim-scoped and therefore empty for browser sessions. `current_is_org_admin()` has the
 * same rationale: SECURITY DEFINER, derives entirely from the caller's own `sub`, and reports
 * only on the caller's own profile.
 */
export const USER_GUARDS = [
  "current_supabase_user_id\\s*\\(\\)",
  "current_profile_ids(_in_org)?\\s*\\(",
  "current_is_org_admin\\s*\\(",
];

/** Admin checks (profile role lookup). */
export const ADMIN_GUARDS = [
  "exists\\s*\\(\\s*select\\s+1\\s+from\\s+(?:public\\.)?profiles",
  // The canonical admin helper. SECURITY DEFINER, resolves the caller's own profile by
  // (supabase_sub, org) and returns true only for admin/super_admin (or a developer),
  // so it is an admin guard, not merely an org scope.
  "current_is_org_admin\\s*\\(",
  "role\\s*=\\s*'super_admin'",
  "role\\s*=\\s*'admin'",
];

export const rlsAuditConfig: AuditConfig = {
  browserRoles: ["anon", "authenticated", "public"],
  scopeGuards: [...ORG_GUARDS, ...USER_GUARDS],
  adminGuards: ADMIN_GUARDS,
  realtimePublications: ["supabase_realtime"],
  tables: {
    /**
     * Tables allowed to have RLS disabled. Empty: every public table has RLS enabled.
     *
     * This list used to carry nine entries, three of them marked "core tenant table without RLS".
     * All nine in fact had RLS — the audit simply could not see the migrations that enabled it
     * (PLA-924). Stale suppressions in a security guard read as outstanding debt that does not
     * exist, and hide the debt that does.
     */
    rlsDisabled: [],

    /**
     * Tables whose policies are explicitly expected to be admin-gated (no broad SELECT).
     *
     * `app_config` and `suppressed_addresses` belong here but are left out until their SELECT
     * policies gain an admin guard (playa-pprs5): both are `USING (org_id = current_org_id())`, so
     * any member of the camp can read them. The old audit never enforced this for either table.
     */
    adminOnly: [
      "api_keys",
      "givebutter_integrations",
      "org_google_connections",
      "dismissed_duplicates",
      "account_merge_logs",
      "email_logs",
      "email_retries",
      // Waffles import synthesizes one live single-use code per scholarship; members must not list them.
      "discount_codes",
    ],

    /** Tables intentionally exposed only to bypass-RLS service roles; no policies means deny-all for browser roles. */
    denyAll: [
      // Demo fixture manifests are read/written only by the protected seed/reset service role.
      "demo_environment_markers",
      "demo_fixture_manifests",
      // ADR-123: immutable public submission receipts are server-only; runtime tests verify grants.
      "public_application_submission_receipts",
      // ADR-107: receipt access is exclusively through verified member API requests.
      "notification_reads",
      // Global deletion claims are managed only through dbAdmin; browser access stays denied.
      "account_deletions",
      // playa-0i3qp.11.5.10: unflagged legacy annual writes, written by a trigger, read by service_role.
      "legacy_annual_write_audit",
      // playa-0i3qp.11.5.13: the platform import lease; server-only (dbAdmin), every browser grant revoked.
      "migration_runs",
      // ADR-136: per-API-key request counters, written only by the services/api rate limiter through dbAdmin.
      // Browser grants revoked, RLS on with no policy.
      "api_key_rate_limits",
      // Payer requests expose personal shelter intentions; API enforces actor + tenant scope.
      "shelter_payer_requests",
      "refund_events",
      "migration_sessions",
      // Sync history exposes our failure modes and whether the BM API key is configured at all.
      // Operational data, not public reference data — service role only (PLA-989 / ADR-063).
      "bm_sync_runs",
      // Semantic vectors and provider health are private operational search data.
      "bm_embeddings",
      "bm_embedding_runs",
      // PLA-998. Both reached exclusively through dbAdmin, so no policy is the correct policy
      // set: circuit-breaker state is infra, and booking tokens are bearer credentials that no
      // browser role should ever read or mint.
      "circuit_breaker_state",
      "interview_booking_tokens",
      // playa-0i3qp.11.116. Votes are written only by voteOnCatalogItem through dbAdmin, which keeps
      // packing_catalog_items.vote_score in step; a browser write would skip the score.
      "packing_catalog_votes",
      // PLA-924. Surfaced once the audit began reading the database instead of migration text.
      // Each is read only through dbAdmin (no dbRls call sites), so deny-all is intentional.
      "organizations", // resolved by host via dbAdmin (portal-auth/org-context, auth-app/branding)
      "org_integrations", // integration config + vault references, admin surfaces only
      "waiver_templates", // no application reader at all today
      "exchange_codes", // auth-app OAuth exchange codes — bearer credentials
      "refresh_tokens", // auth-app refresh tokens — bearer credentials
      "security_events", // append-only audit log, system-managed
      "platform_staff", // platform console roster, dbAdmin-managed
      // PLA-1185. Scheduled-job run ledger: written by services/api through dbAdmin, read by
      // cron_scheduled_job_alerts(). Exposes failure modes and whether the job key is configured.
      "scheduled_job_runs",
      // PLA-1272. OTP challenges: the row holds an otp_code MAC, and a 6-digit code is
      // brute-forceable from it, so no browser role may read it. Read/written only through
      // dbAdmin by the phone-verification domain.
      "phone_verifications",
      // Waffles cutover. Invite delivery receipts (idempotency claims for application emails):
      // written and read only through dbAdmin by the applications workflow domain.
      "application_workflow_deliveries",
      // Waffles cutover. Per-interviewer calendar feed bearer tokens: read and rotated only
      // through dbAdmin by the scheduling domain, so no browser role may read them.
      "profile_calendar_feed_tokens",
    ],

    /** Tables whose policies CAN be public-access (listings, communities, etc.). */
    public: [
      "listings",
      "listing_images",
      "listing_replies",
      "listing_flags",
      "communities",
      "page_blocks",
      "public_api_keys",
      // Burning Man reference data (PLA-989 / ADR-063). Already public on burningman.org, and
      // ADR-062 keeps the REST surface serving it unauthenticated. Read-only for browser roles:
      // there are no write policies, and contact PII is withheld by column grant rather than by
      // policy — see bm-reference-rls.integration.test.ts, which proves both at runtime.
      "bm_camps",
      "bm_art",
      "bm_events",
      // Denormalized occurrence rows for mobile (PLA-1183 / ADR-094). Same public reference
      // posture as bm_events: SELECT using(true), no write policies for browser roles.
      "bm_occurrences",
      // Burning Man packing-list base template (20260808201949_packing_template_composition.sql).
      // Public reference data served anonymously via /api/public/packing-list. Read-only: SELECT
      // policy with no write policy. The per-org and per-user hide/override tables have proper
      // org_id/user_id guards.
      "packing_template_items",
      // Global, not tenant-scoped.
      "global_accounts",
      // Lookup/reference data, not tenant-scoped.
      "fee_tiers",
    ],

    /** Known gaps that predate the audit. Documented tech debt, not regressions. */
    unscopedPolicies: {
      packing_catalog_items: ["packing_catalog_select"], // TODO: PLA-341 follow-up
    },
  },
};
