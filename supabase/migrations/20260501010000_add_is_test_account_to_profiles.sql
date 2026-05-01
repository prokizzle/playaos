-- Adds is_test_account flag to profiles. Drizzle schema (src/lib/drizzle/schema/schema.ts)
-- already references this column; this migration backfills the actual DB.
-- Without it, ANY profile query selecting all columns fails with
-- "column \"is_test_account\" does not exist", which manifests in the portal
-- as the NotAMember screen for every authenticated user.

ALTER TABLE "public"."profiles"
  ADD COLUMN IF NOT EXISTS "is_test_account" boolean NOT NULL DEFAULT false;

-- Marker for E2E-seeded users so production queries can exclude them.
COMMENT ON COLUMN "public"."profiles"."is_test_account"
  IS 'True for users created by e2e/scripts/seed-clerk-users.ts. Filter out in production-facing queries.';
