-- Add container_service field to profiles for tracking which container truck
-- service a member is using to ship items to playa
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS container_service text;
