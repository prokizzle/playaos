-- Migration: Enhance Summer Camp for dual-purpose page
-- Adds marketing/event-hub fields to events, replaces lodging_type with nights_attending on RSVPs

-- ============================================================
-- 1. New columns on summer_camp_events
-- ============================================================

ALTER TABLE summer_camp_events
  ADD COLUMN IF NOT EXISTS hero_image_url TEXT,
  ADD COLUMN IF NOT EXISTS tagline TEXT,
  ADD COLUMN IF NOT EXISTS details_markdown TEXT,
  ADD COLUMN IF NOT EXISTS itinerary JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS packing_list JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS directions_url TEXT,
  ADD COLUMN IF NOT EXISTS directions_notes TEXT,
  ADD COLUMN IF NOT EXISTS group_chat_url TEXT,
  ADD COLUMN IF NOT EXISTS registration_deadline DATE,
  ADD COLUMN IF NOT EXISTS available_nights JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS cost_per_night DECIMAL(10,2);

COMMENT ON COLUMN summer_camp_events.itinerary IS 'JSONB array of {date, label, items: [{time, title, description?, location?}]}';
COMMENT ON COLUMN summer_camp_events.packing_list IS 'JSONB array of {category, items: [string]}';
COMMENT ON COLUMN summer_camp_events.available_nights IS 'JSONB array of date strings members can select for overnight stays';
COMMENT ON COLUMN summer_camp_events.cost_per_night IS 'Per-night Airbnb cost split per person';

-- ============================================================
-- 2. Modify summer_camp_rsvps: add nights_attending, drop old lodging columns
-- ============================================================

ALTER TABLE summer_camp_rsvps
  ADD COLUMN IF NOT EXISTS nights_attending JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_day_trip_only BOOLEAN DEFAULT false;

COMMENT ON COLUMN summer_camp_rsvps.nights_attending IS 'JSONB array of date strings for nights the member is staying at the Airbnb';
COMMENT ON COLUMN summer_camp_rsvps.is_day_trip_only IS 'True if member is only coming for daytime work, not staying overnight';

-- Drop old columns (lodging_type, needs_bed, owes_airbnb)
ALTER TABLE summer_camp_rsvps
  DROP COLUMN IF EXISTS lodging_type,
  DROP COLUMN IF EXISTS needs_bed,
  DROP COLUMN IF EXISTS owes_airbnb;
