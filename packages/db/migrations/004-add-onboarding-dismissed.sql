-- Add onboarding_dismissed column to organizations table
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS onboarding_dismissed boolean NOT NULL DEFAULT false;
