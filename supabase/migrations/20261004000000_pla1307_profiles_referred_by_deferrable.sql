-- PLA-1307: the Waffles migration imports `profiles` in 500-row chunks. `profiles.referred_by_user_id`
-- is a self-referential FK (a member's referrer is another member), and a row in an earlier chunk can
-- refer to a profile that lands in a later chunk — which a per-statement, non-deferrable FK check
-- rejects, rolling back the whole table (the whole profiles import failed on Execute).
--
-- Make the FK DEFERRABLE so the execute engine can `SET CONSTRAINTS ALL DEFERRED` for the insert
-- transaction and have it checked once at COMMIT, after every profile row is present. This is a
-- metadata-only change (no table rewrite); normal behavior is unchanged because it stays
-- INITIALLY IMMEDIATE — checks are only deferred when a transaction explicitly asks.
set lock_timeout = '2s';
set statement_timeout = '20s';

ALTER TABLE "public"."profiles"
  ALTER CONSTRAINT "profiles_referred_by_user_id_fkey" DEFERRABLE INITIALLY IMMEDIATE;
