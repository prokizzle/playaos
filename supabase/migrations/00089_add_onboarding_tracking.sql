-- Migration: Add onboarding tracking columns and camp_settings table
-- Part of: Camp Content & Onboarding System

-- Add onboarding tracking columns to profiles
ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS whatsapp_joined_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS meownual_acknowledged_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS bike_rental_interest BOOLEAN,
ADD COLUMN IF NOT EXISTS selected_dues_tier TEXT CHECK (selected_dues_tier IN ('base', 'standard', 'supporter', 'patron'));

-- Add acknowledgment column to applications
ALTER TABLE applications
ADD COLUMN IF NOT EXISTS acknowledged_expectations BOOLEAN DEFAULT false;

-- Create camp_settings table for admin-editable URLs
CREATE TABLE IF NOT EXISTS camp_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT,
  updated_at TIMESTAMPTZ DEFAULT now(),
  updated_by UUID REFERENCES auth.users(id)
);

-- Enable RLS
ALTER TABLE camp_settings ENABLE ROW LEVEL SECURITY;

-- Anyone can read camp settings (public info)
CREATE POLICY "Camp settings are readable by everyone"
  ON camp_settings FOR SELECT
  USING (true);

-- Only admins can update camp settings
CREATE POLICY "Admins can update camp settings"
  ON camp_settings FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Only admins can insert camp settings
CREATE POLICY "Admins can insert camp settings"
  ON camp_settings FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Seed initial camp settings
INSERT INTO camp_settings (key, value, description) VALUES
  ('whatsapp_invite_url', 'https://chat.whatsapp.com/LLUpDKeQNQu47hR3THxTXJ', 'WhatsApp community invite link'),
  ('meownual_url', 'https://docs.google.com/document/d/placeholder', 'Link to the Waffles & House Operations Meownual'),
  ('bike_rental_url', 'https://wafflecamp.com/bikes', 'W&H Hub bicycle rental page'),
  ('instagram_url', 'https://instagram.com/wafflesandhouse', 'Camp Instagram profile'),
  ('scholarship_email', 'treasurer@example.org', 'Email for scholarship inquiries')
ON CONFLICT (key) DO NOTHING;

-- Add comment for documentation
COMMENT ON TABLE camp_settings IS 'Key-value store for admin-editable camp configuration (URLs, contact info, etc.)';
COMMENT ON COLUMN profiles.whatsapp_joined_at IS 'Timestamp when member confirmed joining the WhatsApp group';
COMMENT ON COLUMN profiles.meownual_acknowledged_at IS 'Timestamp when member confirmed reading the Meownual';
COMMENT ON COLUMN profiles.bike_rental_interest IS 'Whether member is interested in bike rental (NULL = not answered)';
COMMENT ON COLUMN profiles.selected_dues_tier IS 'Dues tier selected by member: base, standard, supporter, patron';
COMMENT ON COLUMN applications.acknowledged_expectations IS 'Whether applicant acknowledged camp expectations in Step 0';
