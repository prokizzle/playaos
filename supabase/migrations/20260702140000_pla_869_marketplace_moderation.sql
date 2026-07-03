-- PLA-869: marketplace moderation — a reviewable `hidden` listing status.
--
-- A public listing that accumulates enough distinct flags is auto-hidden pending
-- admin review (application logic in flagListing). `hidden` drops the listing from
-- the public/camp browse RLS (which require status = 'active') without the
-- terminality of an admin `removed`: an admin restores it to `active` or confirms
-- `removed` from the moderation queue.
--
-- Widening the allowed set — every existing row ('active'/'removed') already
-- satisfies the new check. Adding it NOT VALID skips the full-table scan (and its
-- ACCESS EXCLUSIVE lock); the constraint is still enforced on every future
-- INSERT/UPDATE, and no VALIDATE is needed because there are no pre-existing rows
-- that could violate it. (A separate VALIDATE would block reads in this
-- single-transaction migration — see .squawk.toml assume_in_transaction.)

set lock_timeout = '2s';
set statement_timeout = '30s';

alter table public.listings drop constraint listings_status_check;

alter table public.listings
  add constraint listings_status_check
  check (status = any (array['active', 'removed', 'hidden']::text[]))
  not valid;
