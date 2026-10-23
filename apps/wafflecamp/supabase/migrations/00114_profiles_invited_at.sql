-- Migration: Add invited_at to profiles
-- NULL means imported from sheets but not yet invited to log in
-- Set to current timestamp when invitation email is sent

ALTER TABLE profiles ADD COLUMN invited_at TIMESTAMPTZ;
