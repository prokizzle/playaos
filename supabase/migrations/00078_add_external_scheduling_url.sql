-- Add external scheduling URL option for interviewers
-- Allows admins to use their own scheduling tool (Calendly, Cal.com, etc.)
-- instead of connecting Google Calendar

ALTER TABLE interviewers
ADD COLUMN IF NOT EXISTS external_scheduling_url TEXT,
ADD COLUMN IF NOT EXISTS scheduling_type TEXT DEFAULT 'google' CHECK (scheduling_type IN ('google', 'external'));

-- Add comment for documentation
COMMENT ON COLUMN interviewers.external_scheduling_url IS 'External scheduling link (Calendly, Cal.com, etc.) - used when scheduling_type is external';
COMMENT ON COLUMN interviewers.scheduling_type IS 'How this interviewer manages scheduling: google (OAuth) or external (own link)';
