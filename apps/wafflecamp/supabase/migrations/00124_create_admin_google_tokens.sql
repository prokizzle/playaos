-- Migration: Extract Google OAuth tokens from interviewers into dedicated table
-- This enables multi-service Google OAuth (Calendar, Drive, Contacts) without
-- coupling tokens to the interview-scheduling-specific interviewers table.

-- 1. Create the new table
CREATE TABLE admin_google_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  token_expires_at TIMESTAMPTZ NOT NULL,
  granted_scopes TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT admin_google_tokens_user_id_key UNIQUE (user_id)
);

-- Index for user lookups
CREATE INDEX idx_admin_google_tokens_user_id ON admin_google_tokens(user_id);

-- 2. Backfill from interviewers table
INSERT INTO admin_google_tokens (user_id, access_token, refresh_token, token_expires_at, granted_scopes)
SELECT
  user_id,
  google_access_token,
  google_refresh_token,
  COALESCE(google_token_expires_at, now()),
  ARRAY[
    'https://www.googleapis.com/auth/calendar.readonly',
    'https://www.googleapis.com/auth/calendar.events'
  ]
FROM interviewers
WHERE google_access_token IS NOT NULL
  AND google_refresh_token IS NOT NULL;

-- 3. Drop old token columns from interviewers
ALTER TABLE interviewers DROP COLUMN IF EXISTS google_access_token;
ALTER TABLE interviewers DROP COLUMN IF EXISTS google_refresh_token;
ALTER TABLE interviewers DROP COLUMN IF EXISTS google_token_expires_at;

-- 4. RLS policies
ALTER TABLE admin_google_tokens ENABLE ROW LEVEL SECURITY;

-- Admins can read their own tokens
CREATE POLICY "Admins can read own tokens"
  ON admin_google_tokens
  FOR SELECT
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Admins can insert their own tokens
CREATE POLICY "Admins can insert own tokens"
  ON admin_google_tokens
  FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Admins can update their own tokens
CREATE POLICY "Admins can update own tokens"
  ON admin_google_tokens
  FOR UPDATE
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Admins can delete their own tokens (disconnect)
CREATE POLICY "Admins can delete own tokens"
  ON admin_google_tokens
  FOR DELETE
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Service role bypasses RLS (needed for booking routes and OAuth callback)
-- This is automatic in Supabase — service role always bypasses RLS.

-- 5. Updated_at trigger
CREATE OR REPLACE FUNCTION update_admin_google_tokens_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER admin_google_tokens_updated_at
  BEFORE UPDATE ON admin_google_tokens
  FOR EACH ROW
  EXECUTE FUNCTION update_admin_google_tokens_updated_at();
