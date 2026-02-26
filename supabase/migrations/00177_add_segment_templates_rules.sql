-- Migration: Add rules column to segment_templates for visual rule builder
-- Visual rules are stored as JSONB and compiled to sql_template when saving (in waffle-campaigns app).

-- Create table if it doesn't exist (schema lives in waffle-campaigns/schema.sql, mirrored here)
CREATE TABLE IF NOT EXISTS public.segment_templates (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  sql_template TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.segment_templates
  ADD COLUMN IF NOT EXISTS rules JSONB DEFAULT NULL;

COMMENT ON COLUMN public.segment_templates.rules IS 'Visual rule definition (conditions + combine). When set, sql_template is generated from rules in waffle-campaigns.';
