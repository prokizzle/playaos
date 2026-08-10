-- PLA-1026: Fix profiles text[] defaults that drifted to '{""}' (one empty string).
--
-- admin_roles was already corrected in 20260501020000, but a later db:pull rewrote the
-- Drizzle declaration back to .default([""]). shift_capabilities and team_interests never
-- got the DB fix and still default to '{""}' from the remote_schema baseline.
--
-- Align all three columns with empty-array defaults and scrub leftover '{""}' rows.
-- Real non-empty arrays (e.g. '{"finance"}') are left untouched.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

ALTER TABLE "public"."profiles"
  ALTER COLUMN "admin_roles" SET DEFAULT '{}'::text[],
  ALTER COLUMN "shift_capabilities" SET DEFAULT '{}'::text[],
  ALTER COLUMN "team_interests" SET DEFAULT '{}'::text[];

UPDATE "public"."profiles"
SET "admin_roles" = '{}'::text[]
WHERE "admin_roles" = '{""}'::text[]
   OR "admin_roles" IS NULL;

UPDATE "public"."profiles"
SET "shift_capabilities" = '{}'::text[]
WHERE "shift_capabilities" = '{""}'::text[]
   OR "shift_capabilities" IS NULL;

UPDATE "public"."profiles"
SET "team_interests" = '{}'::text[]
WHERE "team_interests" = '{""}'::text[]
   OR "team_interests" IS NULL;
