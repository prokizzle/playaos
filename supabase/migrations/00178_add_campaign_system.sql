-- Migration: Campaign system tables
-- Adds user_profiles, campaigns, campaign_email_logs, pgmq campaign queue,
-- and supporting functions for the waffle-campaigns email/push platform.
--
-- NOTE: The waffle-campaigns app originally defined these via schema.sql.
--       waffles-admin-app is the canonical source of truth for all migrations.
--       email_logs is renamed campaign_email_logs to avoid conflict with the
--       existing email_logs table (transactional email tracking, migration 00014).

-- ── user_profiles ─────────────────────────────────────────────────────────────
-- Campaign-specific user state: subscription status, bounce tracking.
-- Distinct from public.profiles (member profile data).

CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  unsubscribed_at TIMESTAMPTZ,
  bounced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Auto-create a user_profiles row when a new auth user is created.
-- Uses a separate function/trigger name to avoid conflict with the existing
-- handle_new_user() trigger that creates public.profiles rows.
CREATE OR REPLACE FUNCTION public.create_campaign_user_profile()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.user_profiles (id, email)
  VALUES (NEW.id, COALESCE(NEW.email, ''))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created_campaign_profile ON auth.users;
CREATE TRIGGER on_auth_user_created_campaign_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.create_campaign_user_profile();

-- ── campaigns ─────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject TEXT NOT NULL,
  html_body TEXT,
  text_body TEXT,
  segment_sql TEXT NOT NULL DEFAULT 'SELECT p.id, p.email FROM profiles p JOIN user_profiles up ON up.id = p.id WHERE up.unsubscribed_at IS NULL AND up.bounced_at IS NULL',
  segment_year INTEGER,
  push_enabled BOOLEAN DEFAULT false,
  push_title TEXT,
  push_body TEXT,
  push_data JSONB DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending', 'sending', 'completed', 'failed')),
  scheduled_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID REFERENCES auth.users(id)
);

-- ── campaign_email_logs ───────────────────────────────────────────────────────
-- Tracks per-recipient send results for campaigns.
-- Named campaign_email_logs (not email_logs) to avoid conflict with the
-- existing email_logs table used for transactional email tracking.

CREATE TABLE IF NOT EXISTS public.campaign_email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  ses_message_id TEXT,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'bounced', 'complained')),
  sent_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(campaign_id, user_id)
);

-- ── pgmq campaign_send queue ──────────────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS pgmq;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'pgmq' AND p.proname = 'create_queue'
  ) THEN
    PERFORM pgmq.create_queue('campaign_send');
  ELSE
    PERFORM pgmq.create('campaign_send');
  END IF;
END $$;

-- ── indexes ───────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_campaigns_status ON public.campaigns(status);
CREATE INDEX IF NOT EXISTS idx_campaigns_scheduled_at ON public.campaigns(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_campaign_email_logs_campaign_id ON public.campaign_email_logs(campaign_id);
CREATE INDEX IF NOT EXISTS idx_user_profiles_unsubscribed ON public.user_profiles(unsubscribed_at);
CREATE INDEX IF NOT EXISTS idx_user_profiles_bounced ON public.user_profiles(bounced_at);

-- ── RLS ───────────────────────────────────────────────────────────────────────

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_email_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own campaign profile" ON public.user_profiles
  FOR SELECT USING (auth.uid() = id);

CREATE POLICY "Service role can manage user_profiles" ON public.user_profiles
  FOR ALL USING (auth.role() = 'service_role');

CREATE POLICY "Authenticated users can manage campaigns" ON public.campaigns
  FOR ALL USING (auth.role() IN ('authenticated', 'service_role'));

CREATE POLICY "Authenticated users can read campaign email logs" ON public.campaign_email_logs
  FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Service role can manage campaign email logs" ON public.campaign_email_logs
  FOR ALL USING (auth.role() = 'service_role');

-- ── get_segment_recipients ────────────────────────────────────────────────────
-- Safely executes a segment SQL query, substituting $year and returning
-- (id UUID, email TEXT). Only SELECT statements are permitted.

CREATE OR REPLACE FUNCTION public.get_segment_recipients(
  p_segment_sql TEXT,
  p_year INTEGER DEFAULT NULL
)
RETURNS TABLE(id UUID, email TEXT) AS $$
DECLARE
  v_year INTEGER;
  v_sql TEXT;
BEGIN
  v_year := COALESCE(p_year, EXTRACT(YEAR FROM NOW())::INTEGER);

  IF p_segment_sql !~* '^SELECT' THEN
    RAISE EXCEPTION 'Only SELECT queries are allowed';
  END IF;

  v_sql := replace(p_segment_sql, '$year', v_year::TEXT);

  RETURN QUERY EXECUTE v_sql;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ── push helper functions for campaigns ───────────────────────────────────────

CREATE OR REPLACE FUNCTION public.queue_push_for_segment(
  p_campaign_id UUID,
  p_title TEXT,
  p_body TEXT,
  p_data JSONB DEFAULT '{}',
  p_segment_sql TEXT DEFAULT NULL,
  p_segment_year INTEGER DEFAULT NULL
)
RETURNS INTEGER AS $$
DECLARE
  v_count INTEGER := 0;
  v_year INTEGER;
  v_segment_user_ids UUID[];
BEGIN
  -- Resolve segment recipients when SQL is provided; otherwise target all active tokens
  IF p_segment_sql IS NOT NULL THEN
    v_year := COALESCE(p_segment_year, EXTRACT(YEAR FROM NOW())::INTEGER);
    SELECT ARRAY_AGG(id) INTO v_segment_user_ids
    FROM get_segment_recipients(p_segment_sql, v_year);
  END IF;

  INSERT INTO push_queue (campaign_id, user_id, platform, token, title, body, data)
  SELECT
    p_campaign_id,
    dt.user_id,
    dt.platform,
    dt.token,
    p_title,
    p_body,
    p_data
  FROM device_tokens dt
  LEFT JOIN push_settings ps ON ps.user_id = dt.user_id
  WHERE dt.is_active = true
    AND COALESCE(ps.push_enabled, true) = true
    AND (v_segment_user_ids IS NULL OR dt.user_id = ANY(v_segment_user_ids));

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.queue_push_for_user(
  p_user_id UUID,
  p_title TEXT,
  p_body TEXT,
  p_data JSONB DEFAULT '{}'
)
RETURNS INTEGER AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  INSERT INTO push_queue (user_id, platform, token, title, body, data)
  SELECT
    dt.user_id,
    dt.platform,
    dt.token,
    p_title,
    p_body,
    p_data
  FROM device_tokens dt
  LEFT JOIN push_settings ps ON ps.user_id = dt.user_id
  WHERE dt.user_id = p_user_id
    AND dt.is_active = true
    AND COALESCE(ps.push_enabled, true) = true;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ── segment_templates seed data ───────────────────────────────────────────────
-- Default templates; use ON CONFLICT DO NOTHING so re-runs are safe.

INSERT INTO public.segment_templates (name, description, sql_template) VALUES
  ('All Active Members', 'All members who have not unsubscribed or bounced',
   'SELECT p.id, p.email FROM profiles p JOIN user_profiles up ON up.id = p.id WHERE up.unsubscribed_at IS NULL AND up.bounced_at IS NULL'),
  ('Members Attending This Year', 'Members with confirmed tickets for the current year',
   'SELECT p.id, p.email FROM profiles p JOIN user_profiles up ON up.id = p.id JOIN member_camp_years mcy ON mcy.user_id = p.id WHERE up.unsubscribed_at IS NULL AND up.bounced_at IS NULL AND mcy.year = $year AND mcy.ticket_status = ''confirmed'''),
  ('Members with Outstanding Balance', 'Members who have not paid base dues',
   'SELECT p.id, p.email FROM profiles p JOIN user_profiles up ON up.id = p.id JOIN member_dues_status mds ON mds.user_id = p.id WHERE up.unsubscribed_at IS NULL AND up.bounced_at IS NULL AND mds.has_paid_base_dues = false'),
  ('Build Week Attendees', 'Members attending build week',
   'SELECT p.id, p.email FROM profiles p JOIN user_profiles up ON up.id = p.id JOIN member_camp_years mcy ON mcy.user_id = p.id WHERE up.unsubscribed_at IS NULL AND up.bounced_at IS NULL AND mcy.year = $year AND mcy.is_build_week = true'),
  ('RV Owners', 'Members who own an RV shelter',
   'SELECT p.id, p.email FROM profiles p JOIN user_profiles up ON up.id = p.id JOIN member_dues_status mds ON mds.user_id = p.id WHERE up.unsubscribed_at IS NULL AND up.bounced_at IS NULL AND mds.owns_rv_shelter = true'),
  ('Email Marketing Opt-In', 'Members who opted in to email marketing',
   'SELECT p.id, p.email FROM profiles p JOIN user_profiles up ON up.id = p.id WHERE up.unsubscribed_at IS NULL AND up.bounced_at IS NULL AND p.email_marketing_opt_in = true'),
  ('Has Unsigned Documents', 'Members with pending document signatures',
   'SELECT p.id, p.email FROM profiles p JOIN user_profiles up ON up.id = p.id WHERE up.unsubscribed_at IS NULL AND up.bounced_at IS NULL AND EXISTS (SELECT 1 FROM documents d WHERE d.requires_esignature AND d.is_active AND NOT EXISTS (SELECT 1 FROM document_signatures ds WHERE ds.user_id = p.id AND ds.document_id = d.id))')
ON CONFLICT DO NOTHING;

COMMENT ON TABLE public.user_profiles IS 'Campaign subscription state per user (unsubscribe/bounce). Distinct from public.profiles.';
COMMENT ON TABLE public.campaigns IS 'Email/push campaigns managed via waffle-campaigns app.';
COMMENT ON TABLE public.campaign_email_logs IS 'Per-recipient send results for campaigns. Named campaign_email_logs to avoid conflict with transactional email_logs table.';
