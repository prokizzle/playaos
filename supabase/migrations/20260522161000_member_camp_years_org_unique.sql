-- V8: scope member_camp_years upserts per org (was user_id + year only).
ALTER TABLE "public"."member_camp_years"
  DROP CONSTRAINT IF EXISTS "member_camp_years_user_id_year_key";

ALTER TABLE "public"."member_camp_years"
  ADD CONSTRAINT "member_camp_years_user_id_year_org_id_key"
  UNIQUE ("user_id", "year", "org_id");
