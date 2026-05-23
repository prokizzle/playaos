ALTER TABLE "public"."givebutter_widgets"
  DROP CONSTRAINT IF EXISTS "givebutter_widgets_category_tier_year_unique";

ALTER TABLE "public"."givebutter_widgets"
  ADD CONSTRAINT "givebutter_widgets_org_category_tier_year_unique"
  UNIQUE ("org_id", "category", "tier_key", "year");
