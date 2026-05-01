-- Fix profiles.admin_roles default + clean up bogus '{""}' values.
--
-- SECURITY: The previous default was `'{""}'::text[]` — an array containing one
-- empty string. The portal admin layout treats `adminRoles.length > 0` as
-- "user has at least one admin sub-role" → grants admin access. With the bad
-- default, ALL users got admin access. The Drizzle schema definition
-- (`text("admin_roles").array().default([])`) was correct, but the underlying
-- DB column kept the legacy default.
--
-- This migration:
--   1. Replaces the column default with an empty array (matches Drizzle).
--   2. Rewrites existing `'{""}'` rows to `'{}'`.
-- Real admins (with values like `'{"finance"}'`) are untouched.

ALTER TABLE "public"."profiles"
  ALTER COLUMN "admin_roles" SET DEFAULT '{}'::text[];

UPDATE "public"."profiles"
SET "admin_roles" = '{}'::text[]
WHERE "admin_roles" = '{""}'::text[]
   OR "admin_roles" IS NULL;
