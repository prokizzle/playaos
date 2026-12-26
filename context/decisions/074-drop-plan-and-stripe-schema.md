# Decision: Drop the plan and Stripe schema

## Context

The paywall was removed from code in #2556 (platform Stripe billing) and #2559 (plan model, per-key rate limits). The database still held the unused plan and Stripe columns, the never-configured Stripe FDW objects, and the retired per-org `rate_limits` table.

## Decision

Migration `20261225190000_drop_plan_stripe_schema.sql`:

- Drops `organizations.plan`, `plan_expires_at`, `stripe_customer_id`, `stripe_subscription_id`, `last_stripe_event_at` and `org_configs.plan_tier`.
- Drops the Stripe FDW objects the PLA-339 migration creates, if present (`public.stripe_open_invoices`, foreign tables in schema `stripe`, `stripe_server` and its user mappings). Keeps the `wrappers` extension, schema `stripe` and `stripe_wrapper` (dashboard-made, likely owned by `supabase_admin`).
- Deletes `webhook_logs` rows with provider `stripe` and removes `stripe` from `webhook_logs_provider_check`.
- Drops `public.rate_limits`, `cron_rate_limits_cleanup()` and the `cron-rate-limits-cleanup` job.
- Replaces the "Start Free" / "See Pricing" CTAs in the global `home` page_blocks row, block by block, only where the old copy remains. The global `pricing` row is left for a separate decision.
- Drops the `organizations` / `org_configs` columns last, to keep the ACCESS EXCLUSIVE lock on `organizations` short.
- Code rollback after this runs is safe only to a deployment built from #2559 (`b59c31ef4`) or later.

Production before the drop: 3 orgs, all `free`, no Stripe ids; 0 `org_configs` rows; 0 Stripe webhook logs; 0 `rate_limits` rows; no FDW objects.

See [ADR-138](../../docs/decisions/138-drop-plan-and-stripe-schema.md).

## Related

- [ADR-138](../../docs/decisions/138-drop-plan-and-stripe-schema.md)
- [ADR-046](../../docs/decisions/046-stripe-billing-architecture.md)
- [ADR-136](../../docs/decisions/136-api-abuse-controls.md)

## Status
- **Created**: 2026-12-25 (Phase: Build)
- **Status**: Accepted
