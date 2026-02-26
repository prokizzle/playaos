-- Email broadcasts: admin-sent broadcast emails
CREATE TABLE email_broadcasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  filter_criteria JSONB,
  sent_by UUID REFERENCES members(id),
  sent_at TIMESTAMPTZ,
  recipient_count INT,
  year INT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_email_broadcasts_year ON email_broadcasts(year);
CREATE INDEX idx_email_broadcasts_sent_at ON email_broadcasts(sent_at);

-- Email logs: all sent emails for tracking
CREATE TABLE email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members(id) ON DELETE SET NULL,
  email_type TEXT NOT NULL,
  broadcast_id UUID REFERENCES email_broadcasts(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  sent_at TIMESTAMPTZ DEFAULT NOW(),
  opened_at TIMESTAMPTZ,
  clicked_at TIMESTAMPTZ
);

CREATE INDEX idx_email_logs_member ON email_logs(member_id);
CREATE INDEX idx_email_logs_type ON email_logs(email_type);
CREATE INDEX idx_email_logs_sent_at ON email_logs(sent_at);
