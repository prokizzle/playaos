# ADR-138: Drop the plan and Stripe schema

**Status**: Accepted
**Date**: 2026-12-25

## Context

PlayaOS is open source under AGPL-3.0 and camps do not pay PlayaOS. The paywall was removed in
steps:

- #2556 removed platform Stripe billing, the Stripe webhook route and the marketing `/pricing` page.
- #2557 added `api_key_rate_limits` (ADR-136).
- #2559 removed the plan model from code, API, SDK and MCP, moved rate limiting to
  `api_key_rate_limits`, and stopped declaring the plan and Stripe columns in Drizzle.

The database still held the schema those changes left unused. ADR-046 and ADR-136 said a later
migration would drop it. This is that migration (the contract step after #2559's expand-free code
change).

## Decision

One migration, `supabase/migrations/20261225190000_drop_plan_stripe_schema.sql`, drops:

| Object | Kind | Production state before the drop (2026-12-25) |
|---|---|---|
| `organizations.plan` | column (`text DEFAULT 'free'`) | 3 orgs, all `free` |
| `organizations.plan_expires_at` | column | all NULL |
| `organizations.stripe_customer_id` | column | all NULL |
| `organizations.stripe_subscription_id` | column | all NULL |
| `organizations.last_stripe_event_at` | column | all NULL |
| `org_configs.plan_tier` | column | table has 0 rows |
| `public.stripe_open_invoices` | view | absent |
| foreign tables in schema `stripe` | FDW | absent |
| user mappings for `stripe_server`, server `stripe_server` | FDW | absent |
| `public.rate_limits` | table | 0 rows |
| `public.cron_rate_limits_cleanup()` | function | present |
| `cron-rate-limits-cleanup` | pg_cron job | present (every minute) |

It also:

- deletes `webhook_logs` rows with `provider = 'stripe'` (0 in production; 2 rows in the table) and
  recreates `webhook_logs_provider_check` without `stripe`, matching the Drizzle schema from #2559;
- rewrites the CTAs of the global `home` row in `page_blocks`: "Start Free" (`{APP_URL}/login`)
  and "See Pricing" (`/pricing`) become "Request your camp's portal" (the camp-request mailto,
  ADR-135) and "See all camp features" (`/features`), the same CTAs the coded home page has used
  since #2556. The UPDATE matches only while the old copy is present, and each block is rewritten
  only while that block still has the old copy, so it is idempotent and never overwrites an
  admin's edit.

The column drops on `organizations` and `org_configs` run last in the file. `ALTER TABLE` holds an
ACCESS EXCLUSIVE lock until commit and `organizations` is read on every request, so running the
other statements first keeps that lock window short.

The Stripe FDW statements are all `IF EXISTS` and cover only the objects the PLA-339 migration
creates (view, foreign tables, user mappings, server). That migration skipped itself because Vault
had no `stripe_api_key`, so none of those objects exist in production or in a fresh local
database. They are dropped here so that any database that did configure the FDW ends up the same.

### What stays

- **The `wrappers` extension, schema `stripe` and wrapper `stripe_wrapper`.** No repo migration
  creates the schema or the wrapper, so where they exist they were made from the dashboard and are
  likely owned by `supabase_admin`, as the extension is. A `DROP` run as `postgres` from an
  auto-deployed migration can fail on ownership and block every later migration. None of the three
  is used, and production has neither the schema nor the wrapper. Remove them from the Supabase
  dashboard if wanted.
- **The global `pricing` row in `page_blocks`** (the deleted `/pricing` page's paid-plan copy). No
  route reads it. Deleting it is a data deletion outside this change's approved scope, so it is
  left for a separate decision.
- **Vault secrets.** Migrations do not delete Vault secrets. Production has no secret named like
  `stripe` (checked 2026-12-25).
- **The embed config `stripe: { publishableKey: null }` field** (`services/api/src/routes/embed/config.ts`,
  `@playaos/embed-sdk`). It is public API surface, always `null`, and not backed by the database.
  Removing it is a separate, versioned SDK change.
- Legacy pre-Supabase SQL under `migrations/` and `packages/db/migrations/` that once added
  `plan_expires_at`. It is historical and never runs.

### Verification before the drop

- `git grep` across `apps/`, `packages/`, `services/`, `src/`, `scripts/` and `supabase/functions/`:
  no reads or writes of the dropped columns, `rate_limits`, `cron_rate_limits_cleanup` or
  `stripe_open_invoices`, apart from generated types (`src/types/database.types.ts`, edited here) and
  the Drizzle `rateLimits` table (removed here).
- Production catalog (read-only, 5 s statement timeout): no view, materialized view, function,
  policy, trigger, index or constraint depends on the dropped columns; nothing depends on
  `rate_limits` except its own primary key, index and foreign key to `organizations`; no check
  constraint other than `webhook_logs_provider_check` and no enum mentions `stripe`.

## Consequences

- Destructive, not reversible from data: the dropped values were all defaults or NULL, so
  re-adding the columns (nullable; `plan` with `DEFAULT 'free'`) restores the old state. No real
  Stripe data existed. `rate_limits` held only per-minute counters.
- Deploy order: #2559 must be live on every Vercel project (portal, platform, api, auth) before
  this migration reaches production. A build from before #2559 selects `organizations.plan` and
  fails once it is gone.
- `webhook_logs` rejects `provider = 'stripe'` from now on.

### Rollback

- **Schema:** re-add the columns (nullable; `plan` with `DEFAULT 'free'`) and recreate
  `rate_limits` from `20260501200825_create_rate_limits.sql`. The home `page_blocks` row can be
  restored from `20260512120000_seed_home_page_blocks.sql`.
- **Code:** once this migration has run, a Vercel instant rollback is safe only to a deployment
  built from #2559 (`b59c31ef4`) or later. Every older deployment selects `organizations.plan` and
  fails, including ones Vercel still lists as rollback candidates. To roll back further, re-add the
  columns first.

### Manual steps after deploy

1. Stripe dashboard: disable or delete the webhook endpoint that pointed at
   `/api/webhooks/stripe`, and archive the PlayaOS products and prices. Close the account if it
   has no other use.
2. Vercel: confirm no `STRIPE_*` variables remain on `playa-os-portal`, `playa-os-platform`,
   `playa-os-api` or `playa-os-auth` (ADR-046 asked for their removal in #2556).
3. Supabase Vault: if a secret named `stripe_api_key` exists on any project (none in production on
   2026-12-25), delete it from the dashboard.
4. Optional: disable the unused `wrappers` extension from the Supabase dashboard.

## Related

- [ADR-046](./046-stripe-billing-architecture.md) (superseded)
- [ADR-135](./135-staff-only-org-provisioning.md)
- [ADR-136](./136-api-abuse-controls.md)
- [Context decision 074](../../context/decisions/074-drop-plan-and-stripe-schema.md)
