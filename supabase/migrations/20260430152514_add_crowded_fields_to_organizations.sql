ALTER TABLE "public"."organizations"
  ADD COLUMN IF NOT EXISTS "crowded_org_id" text,
  ADD COLUMN IF NOT EXISTS "crowded_chapter_id" text,
  ADD COLUMN IF NOT EXISTS "financial_provider" text,
  ADD COLUMN IF NOT EXISTS "crowded_status" text;
