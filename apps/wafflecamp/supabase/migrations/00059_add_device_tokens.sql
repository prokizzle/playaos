-- Migration: Push Notification Device Tokens
-- Stores APNs device tokens for iOS push notifications

-- Create device_tokens table
CREATE TABLE IF NOT EXISTS device_tokens (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'ios',
  environment TEXT NOT NULL DEFAULT 'production', -- 'sandbox' or 'production'
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Each user can only have one entry per token
  CONSTRAINT device_tokens_user_token_unique UNIQUE (user_id, token)
);

-- Create indexes for efficient queries
CREATE INDEX IF NOT EXISTS idx_device_tokens_user_id ON device_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_device_tokens_active ON device_tokens(is_active) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_device_tokens_platform ON device_tokens(platform);

-- Enable RLS
ALTER TABLE device_tokens ENABLE ROW LEVEL SECURITY;

-- Users can view their own device tokens
CREATE POLICY "Users can view own device tokens"
  ON device_tokens
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Users can insert their own device tokens
CREATE POLICY "Users can insert own device tokens"
  ON device_tokens
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

-- Users can update their own device tokens
CREATE POLICY "Users can update own device tokens"
  ON device_tokens
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Users can delete their own device tokens
CREATE POLICY "Users can delete own device tokens"
  ON device_tokens
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- Admins can view all device tokens (for debugging/support)
CREATE POLICY "Admins can view all device tokens"
  ON device_tokens
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE id = auth.uid()
      AND role IN ('admin', 'super_admin')
    )
  );

-- Service role can do anything (for Edge Functions)
CREATE POLICY "Service role has full access"
  ON device_tokens
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Add updated_at trigger
CREATE OR REPLACE FUNCTION update_device_tokens_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER device_tokens_updated_at
  BEFORE UPDATE ON device_tokens
  FOR EACH ROW
  EXECUTE FUNCTION update_device_tokens_updated_at();

-- Add comments
COMMENT ON TABLE device_tokens IS 'Stores APNs device tokens for push notifications';
COMMENT ON COLUMN device_tokens.platform IS 'Device platform: ios, android';
COMMENT ON COLUMN device_tokens.environment IS 'APNs environment: sandbox (dev builds) or production (TestFlight/App Store)';
COMMENT ON COLUMN device_tokens.is_active IS 'Whether this token is currently active for receiving notifications';
