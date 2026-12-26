-- squawk-ignore-file ban-drop-column,ban-drop-table,constraint-missing-not-valid
--
-- Paywall removal, PR 5: the contract step (ADR-138). Drops the plan and Stripe schema that no
-- code reads since #2556 (platform Stripe billing removed) and #2559 (plan model removed, Drizzle
-- stopped declaring these columns), and the per-org rate limiter that ADR-136 replaced.
--
-- Deploy order: #2559 must be live on every Vercel project (portal, platform, api, auth) before
-- this runs. Code built before #2559 selects organizations.plan and breaks once it is gone.
--
-- What this drops or changes:
--   1. Stripe FDW (PLA-339, 20260612211624_pla_339_stripe_fdw.sql): view public.stripe_open_invoices,
--      every foreign table in schema stripe, user mappings for server stripe_server, server
--      stripe_server: the objects that migration creates. All IF EXISTS: that migration skipped
--      itself when Vault had no stripe_api_key, and production never had one, so in production none
--      of these objects exist (verified 2026-12-25) and this section is a no-op there.
--      Schema stripe, wrapper stripe_wrapper and the wrappers extension stay. No repo migration
--      creates them, so where they exist they were made from the dashboard and are likely owned by
--      supabase_admin; a DROP run as postgres from an auto-deployed migration can fail on ownership
--      and block the deploy. None of the three exist in production. Remove them from the dashboard.
--      The Vault secret stripe_api_key is not touched here (production has none); see ADR-138.
--   2. organizations.plan, plan_expires_at, stripe_customer_id, stripe_subscription_id,
--      last_stripe_event_at and org_configs.plan_tier. No view, function, policy, trigger, index or
--      constraint depends on them (pg_depend, pg_views, pg_proc, pg_policies checked in production).
--      Production data lost: 3 orgs, all plan = 'free', every other column NULL; org_configs has 0
--      rows.
--   3. webhook_logs: rows with provider = 'stripe' are deleted (0 in production) and
--      webhook_logs_provider_check no longer allows 'stripe', matching the Drizzle schema (#2559).
--      The constraint is added NOT VALID and validated in the same transaction: webhook_logs has 2
--      rows in production, so the validation scan is instant.
--   4. public.rate_limits (the per-org counter, 20260501200825_create_rate_limits.sql), its cleanup
--      function public.cron_rate_limits_cleanup() and pg_cron job cron-rate-limits-cleanup. Unused
--      since #2559 moved checkRateLimit to api_key_rate_limits (ADR-136). 0 rows in production.
--   5. The marketing home page_blocks row: the "Start Free" and "See Pricing" CTAs become the
--      camp-request mailto and /features links that the coded home page uses since #2556. The
--      global 'pricing' row (the deleted /pricing page's paid-plan copy) is not touched here.
--
-- Statement order: section 2 (organizations, org_configs) runs last. ALTER TABLE takes an ACCESS
-- EXCLUSIVE lock held until commit, and organizations is read on every request, so the other
-- sections run first to keep that lock window as short as possible.
--
-- Rollback: the columns can be re-added (nullable; plan with DEFAULT 'free') and rate_limits
-- recreated from 20260501200825_create_rate_limits.sql; the dropped values were all defaults or
-- NULL. The home page_blocks row can be restored from 20260506201551 and 20260512120000. The Stripe
-- FDW objects never existed in production. Rolling code back on Vercel is safe only to a deployment
-- built from #2559 (b59c31ef4) or later; an older build selects organizations.plan, so re-add the
-- columns first (ADR-138).

SET lock_timeout = '2s';
SET statement_timeout = '30s';

-- 1. Stripe FDW -----------------------------------------------------------------------------------

DROP VIEW IF EXISTS public.stripe_open_invoices;

DO $$
DECLARE
  ft record;
  um record;
BEGIN
  FOR ft IN
    SELECT foreign_table_schema, foreign_table_name
    FROM information_schema.foreign_tables
    WHERE foreign_table_schema = 'stripe'
  LOOP
    EXECUTE format('DROP FOREIGN TABLE IF EXISTS %I.%I', ft.foreign_table_schema, ft.foreign_table_name);
  END LOOP;

  FOR um IN
    SELECT usename FROM pg_user_mappings WHERE srvname = 'stripe_server'
  LOOP
    IF um.usename = 'public' THEN
      EXECUTE 'DROP USER MAPPING IF EXISTS FOR PUBLIC SERVER stripe_server';
    ELSE
      EXECUTE format('DROP USER MAPPING IF EXISTS FOR %I SERVER stripe_server', um.usename);
    END IF;
  END LOOP;
END $$;

DROP SERVER IF EXISTS stripe_server;

-- 3. Stripe webhook logs --------------------------------------------------------------------------

DELETE FROM public.webhook_logs WHERE provider = 'stripe';

ALTER TABLE public.webhook_logs DROP CONSTRAINT IF EXISTS webhook_logs_provider_check;
ALTER TABLE public.webhook_logs ADD CONSTRAINT webhook_logs_provider_check
  CHECK (provider = ANY (ARRAY['givebutter'::text, 'calcom'::text, 'resend'::text, 'ses'::text, 'documenso'::text]))
  NOT VALID;
ALTER TABLE public.webhook_logs VALIDATE CONSTRAINT webhook_logs_provider_check;

-- 4. Per-org rate limiter -------------------------------------------------------------------------

SELECT cron.unschedule('cron-rate-limits-cleanup')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-rate-limits-cleanup');

DROP FUNCTION IF EXISTS public.cron_rate_limits_cleanup();
DROP TABLE IF EXISTS public.rate_limits;

-- 5. Marketing page blocks ------------------------------------------------------------------------
-- Idempotent: the WHERE clause matches only while the old CTA copy is present, and each CASE
-- branch rewrites its block only while that block still has the old copy. A block an admin edited,
-- or one missing from the row, is left alone.

UPDATE public.page_blocks AS pb
SET
  blocks = (
    SELECT jsonb_agg(
      CASE
        WHEN b ->> 'id' = 'home-hero-1'
          AND (b #>> '{props,primaryCta,label}' = 'Start Free'
            OR b #>> '{props,secondaryCta,href}' = '/pricing') THEN
          jsonb_set(
            jsonb_set(
              b,
              '{props,primaryCta}',
              '{"label": "Request your camp''s portal", "href": "mailto:hello@playaos.app?subject=Request%20a%20camp%20on%20PlayaOS"}'::jsonb
            ),
            '{props,secondaryCta}',
            '{"label": "See all camp features", "href": "/features"}'::jsonb
          )
        WHEN b ->> 'id' = 'home-cta-1' AND b #>> '{props,cta,label}' = 'Start Free' THEN
          jsonb_set(
            b,
            '{props,cta}',
            '{"label": "Request your camp''s portal", "href": "mailto:hello@playaos.app?subject=Request%20a%20camp%20on%20PlayaOS"}'::jsonb
          )
        ELSE b
      END
      ORDER BY e.ord
    )
    FROM jsonb_array_elements(pb.blocks) WITH ORDINALITY AS e(b, ord)
  ),
  updated_at = now()
WHERE pb.page_id = 'home'
  AND pb.org_id IS NULL
  AND jsonb_typeof(pb.blocks) = 'array'
  AND jsonb_path_exists(
    pb.blocks,
    '$[*] ? ((@.id == "home-hero-1" || @.id == "home-cta-1") && (@.props.primaryCta.label == "Start Free" || @.props.secondaryCta.href == "/pricing" || @.props.cta.label == "Start Free"))'
  );

-- 2. Plan and Stripe columns (last: see "Statement order" above) ---------------------------------

ALTER TABLE public.organizations
  DROP COLUMN IF EXISTS plan,
  DROP COLUMN IF EXISTS plan_expires_at,
  DROP COLUMN IF EXISTS stripe_customer_id,
  DROP COLUMN IF EXISTS stripe_subscription_id,
  DROP COLUMN IF EXISTS last_stripe_event_at;

ALTER TABLE public.org_configs
  DROP COLUMN IF EXISTS plan_tier;
