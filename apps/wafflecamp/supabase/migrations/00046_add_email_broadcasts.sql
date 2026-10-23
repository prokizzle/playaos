-- Migration: Extend Email Broadcast System for Phase 3
-- Phase 3: Bulk Email & Broadcast System

-- Add missing columns to existing email_broadcasts table
ALTER TABLE email_broadcasts
ADD COLUMN IF NOT EXISTS body_html TEXT,
ADD COLUMN IF NOT EXISTS filters JSONB DEFAULT '{}';

-- Update filter_criteria to filters if it exists (rename for consistency)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'email_broadcasts' AND column_name = 'filter_criteria'
  ) THEN
    UPDATE email_broadcasts SET filters = COALESCE(filter_criteria, '{}') WHERE filters IS NULL OR filters = '{}';
  END IF;
END $$;

-- Add sender reference if sent_by doesn't exist with profiles
-- Note: sent_by already references profiles via the FK migration 00029

-- Broadcast recipients for detailed tracking (extends email_logs)
CREATE TABLE IF NOT EXISTS email_broadcast_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_id UUID NOT NULL REFERENCES email_broadcasts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id),
  email TEXT NOT NULL,
  sent_at TIMESTAMPTZ DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  opened_at TIMESTAMPTZ,
  clicked_at TIMESTAMPTZ,
  bounced_at TIMESTAMPTZ,
  error TEXT
);

-- Common filter presets for quick selection
CREATE TABLE IF NOT EXISTS email_filter_presets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  filters JSONB NOT NULL,
  is_system BOOLEAN DEFAULT false,
  created_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Insert system filter presets (only if table was just created)
INSERT INTO email_filter_presets (name, description, filters, is_system)
SELECT * FROM (VALUES
  ('All Members', 'All active camp members', '{"role": "member", "status": "approved"}'::jsonb, true),
  ('Unpaid Members', 'Members with outstanding balance', '{"has_unpaid_balance": true}'::jsonb, true),
  ('Build Crew', 'Members on build team', '{"is_build_crew": true}'::jsonb, true),
  ('Virgin Burners', 'First-time Burning Man attendees', '{"is_virgin": true}'::jsonb, true),
  ('Admins Only', 'Camp leadership and admins', '{"role": "admin"}'::jsonb, true),
  ('Tuesday Arrivals', 'Members arriving on Tuesday', '{"arrival_day": "tuesday"}'::jsonb, true),
  ('Wednesday Arrivals', 'Members arriving on Wednesday', '{"arrival_day": "wednesday"}'::jsonb, true),
  ('Need Ticket', 'Members who still need a ticket', '{"ticket_status": "need_ticket"}'::jsonb, true),
  ('Kitchen Team', 'Members assigned to kitchen shifts', '{"has_kitchen_shift": true}'::jsonb, true)
) AS v(name, description, filters, is_system)
WHERE NOT EXISTS (SELECT 1 FROM email_filter_presets WHERE is_system = true LIMIT 1);

-- View for broadcast stats
CREATE OR REPLACE VIEW email_broadcast_stats AS
SELECT
  eb.id,
  eb.subject,
  eb.sent_at,
  eb.recipient_count,
  COUNT(ebr.id) as total_sent,
  COUNT(ebr.delivered_at) as delivered,
  COUNT(ebr.opened_at) as opened,
  COUNT(ebr.clicked_at) as clicked,
  COUNT(ebr.bounced_at) as bounced,
  CASE WHEN COALESCE(eb.recipient_count, 0) > 0
    THEN ROUND(COUNT(ebr.opened_at)::NUMERIC / eb.recipient_count * 100, 1)
    ELSE 0
  END as open_rate,
  CASE WHEN COUNT(ebr.opened_at) > 0
    THEN ROUND(COUNT(ebr.clicked_at)::NUMERIC / COUNT(ebr.opened_at) * 100, 1)
    ELSE 0
  END as click_rate
FROM email_broadcasts eb
LEFT JOIN email_broadcast_recipients ebr ON ebr.broadcast_id = eb.id
GROUP BY eb.id, eb.subject, eb.sent_at, eb.recipient_count
ORDER BY eb.sent_at DESC NULLS LAST;

-- RLS Policies
ALTER TABLE email_broadcast_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_filter_presets ENABLE ROW LEVEL SECURITY;

-- Only admins can manage broadcast recipients
DROP POLICY IF EXISTS "Admins can manage broadcast recipients" ON email_broadcast_recipients;
CREATE POLICY "Admins can manage broadcast recipients"
  ON email_broadcast_recipients
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Filter presets: system presets readable by all, custom by admins
DROP POLICY IF EXISTS "Filter presets access" ON email_filter_presets;
CREATE POLICY "Filter presets access"
  ON email_filter_presets
  FOR ALL
  TO authenticated
  USING (
    is_system = true OR
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Indexes
CREATE INDEX IF NOT EXISTS idx_email_broadcast_recipients_broadcast ON email_broadcast_recipients(broadcast_id);
CREATE INDEX IF NOT EXISTS idx_email_broadcast_recipients_user ON email_broadcast_recipients(user_id);
CREATE INDEX IF NOT EXISTS idx_email_filter_presets_system ON email_filter_presets(is_system);

-- Comments
COMMENT ON TABLE email_broadcast_recipients IS 'Individual recipients and tracking for each broadcast';
COMMENT ON TABLE email_filter_presets IS 'Saved filter configurations for quick recipient selection';
COMMENT ON VIEW email_broadcast_stats IS 'Aggregated statistics for email broadcasts';
