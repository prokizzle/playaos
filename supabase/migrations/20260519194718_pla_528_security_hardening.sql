-- PLA-528: Security hardening from Supabase linter audit
-- (Parity port of waffles-admin PR #284.)
--
-- Two classes of finding addressed here:
--
-- 1. `rls_disabled_in_public` (7 tables) — admin-only / service-role-only
--    tables added after the PR #250 RLS sweep (or excluded from it for
--    nullable-org_id reasons). All callers in apps/auth, src/, services/
--    use `dbAdmin` (service_role) exclusively. We apply the same deny-all
--    defense-in-depth posture used by `rate_limits`
--    (see 20260501200825_create_rate_limits.sql):
--      a) REVOKE table-level grants from `anon` and `authenticated`
--      b) ENABLE ROW LEVEL SECURITY with no policies
--    Either layer alone is sufficient; both together means a future
--    accidental re-GRANT still hits a deny-all RLS gate.
--
-- 2. `function_search_path_mutable` (5 functions) — without an explicit
--    `SET search_path`, an attacker who can manipulate the caller's
--    search_path could redirect unqualified references (e.g. `profiles`
--    in `find_potential_member_duplicates`) to a shadowed object. None
--    of the five are SECURITY DEFINER today, but pinning the path is
--    a cheap hardening and required for any future privilege escalation
--    (matches waffles PR #284, which set this on 44 functions).
--    `'public, pg_temp'` is the conventional safe value used by Supabase
--    examples and by this migration's parity reference.

-- ============================================================================
-- Part 1 — Deny-all RLS on admin-only tables.
-- ============================================================================

-- oauth_clients: per-org OAuth client registrations. Only auth.playaos.app
-- (dbAdmin) reads/writes.
REVOKE ALL ON TABLE "public"."oauth_clients" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."oauth_clients" TO "postgres";
GRANT ALL ON TABLE "public"."oauth_clients" TO "service_role";
ALTER TABLE "public"."oauth_clients" ENABLE ROW LEVEL SECURITY;

-- exchange_codes: short-lived PKCE codes, redeemed at /api/auth/v1/exchange.
-- Only auth.playaos.app (dbAdmin) reads/writes.
REVOKE ALL ON TABLE "public"."exchange_codes" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."exchange_codes" TO "postgres";
GRANT ALL ON TABLE "public"."exchange_codes" TO "service_role";
ALTER TABLE "public"."exchange_codes" ENABLE ROW LEVEL SECURITY;

-- refresh_tokens: rotating refresh tokens with chain tracking. Only
-- auth.playaos.app (dbAdmin) reads/writes; reuse detection invalidates
-- the entire chain.
REVOKE ALL ON TABLE "public"."refresh_tokens" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."refresh_tokens" TO "postgres";
GRANT ALL ON TABLE "public"."refresh_tokens" TO "service_role";
ALTER TABLE "public"."refresh_tokens" ENABLE ROW LEVEL SECURITY;

-- security_events: append-only audit log for auth trust-boundary events.
-- Only auth.playaos.app (dbAdmin) writes; ops dashboards read via dbAdmin.
REVOKE ALL ON TABLE "public"."security_events" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."security_events" TO "postgres";
GRANT ALL ON TABLE "public"."security_events" TO "service_role";
ALTER TABLE "public"."security_events" ENABLE ROW LEVEL SECURITY;

-- organizations: platform-level tenant table. The (platform) console and
-- (portal) layer both read it via dbAdmin / src/lib/org-context.ts. No
-- caller uses dbRls today. Deny-all RLS keeps it locked down even if a
-- future caller wires it into authenticated traffic.
REVOKE ALL ON TABLE "public"."organizations" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."organizations" TO "postgres";
GRANT ALL ON TABLE "public"."organizations" TO "service_role";
ALTER TABLE "public"."organizations" ENABLE ROW LEVEL SECURITY;

-- org_integrations: per-org and platform-scope provider credentials
-- (Resend, SMTP, etc.). `org_id` is nullable — platform-scope rows have
-- org_id IS NULL. Only platform admin actions write; readers all use
-- dbAdmin. Excluded from the PR #250 sweep for that nullable-org_id
-- reason; locking down here for parity.
REVOKE ALL ON TABLE "public"."org_integrations" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."org_integrations" TO "postgres";
GRANT ALL ON TABLE "public"."org_integrations" TO "service_role";
ALTER TABLE "public"."org_integrations" ENABLE ROW LEVEL SECURITY;

-- waiver_templates: legacy WAFW table (no current app callers in PlayaOS;
-- kept around per the "WAFW-removed features stay as optional" project
-- decision). Nullable org_id is the documented reason for sweep exclusion.
-- Deny-all keeps the table closed until a caller is wired up.
REVOKE ALL ON TABLE "public"."waiver_templates" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."waiver_templates" TO "postgres";
GRANT ALL ON TABLE "public"."waiver_templates" TO "service_role";
ALTER TABLE "public"."waiver_templates" ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- Part 2 — Pin search_path on functions flagged by the linter.
-- ============================================================================

-- RLS helpers — called from policy USING / WITH CHECK clauses on ~80 tables.
-- Mutable search_path here is the highest-leverage finding in the audit
-- because every policy evaluation hits these.
ALTER FUNCTION public.current_org_id() SET search_path = 'public, pg_temp';
ALTER FUNCTION public.current_clerk_user_id() SET search_path = 'public, pg_temp';

-- Member-duplicate matcher — references unqualified `profiles`; pinning
-- search_path prevents any future search_path-injection attempt from
-- redirecting it to a shadow table.
ALTER FUNCTION public.find_potential_member_duplicates(uuid) SET search_path = 'public, pg_temp';

-- Wrapper around `public.unaccent`; the body is already schema-qualified
-- but the linter still flags the missing config. Cheap to pin.
ALTER FUNCTION public.immutable_unaccent(text) SET search_path = 'public, pg_temp';

-- Trigger function — purely uses NEW.*; pinning is paranoia-grade hardening.
ALTER FUNCTION public.page_blocks_set_updated_at() SET search_path = 'public, pg_temp';
