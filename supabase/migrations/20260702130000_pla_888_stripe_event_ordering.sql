-- PLA-888: monotonic Stripe event-ordering guard.
--
-- Tracks the `created` time of the last Stripe event applied to this org's plan.
-- Stripe gives no delivery-order guarantee and retries for up to ~3 days, so a
-- redelivered OLDER event could otherwise re-apply a stale plan over a newer
-- state (e.g. a superseded checkout redelivered after a cancellation). The
-- webhook now skips any event whose `created` is older than this stamp.

set lock_timeout = '2s';
set statement_timeout = '30s';

alter table public.organizations
  add column last_stripe_event_at timestamptz;
