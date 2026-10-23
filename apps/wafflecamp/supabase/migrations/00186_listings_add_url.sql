-- Add url column to listings for showcase posts
ALTER TABLE listings ADD COLUMN IF NOT EXISTS url text;
