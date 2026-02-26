-- Add social media profiles to members and optional free-text socials to applications
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS social_media JSONB;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS show_socials_in_directory BOOLEAN DEFAULT false;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS socials TEXT;
