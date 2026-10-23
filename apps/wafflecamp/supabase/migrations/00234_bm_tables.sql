-- BM data tables for PowerSync sync (Burn tab offline-first)
-- Idempotent: safe to run if tables were already created via MCP

CREATE TABLE IF NOT EXISTS bm_camps (
  uid text PRIMARY KEY,
  name text,
  description text,
  location_string text,
  landmark text,
  hometown text,
  url text,
  image_url text,
  year integer NOT NULL
);

CREATE TABLE IF NOT EXISTS bm_art (
  uid text PRIMARY KEY,
  name text,
  description text,
  artist text,
  hometown text,
  location_string text,
  url text,
  donation_link text,
  image_url text,
  year integer NOT NULL,
  gps_latitude double precision,
  gps_longitude double precision
);

CREATE TABLE IF NOT EXISTS bm_events (
  uid text PRIMARY KEY,
  title text,
  description text,
  event_type text,
  event_type_abbr text,
  hosted_by_camp text,
  located_at_art text,
  url text,
  all_day boolean DEFAULT false,
  year integer NOT NULL
);

-- Recreate occurrences only if schema is wrong (has UUID 'id' column from MCP).
-- If already correct (composite PK), this is a no-op.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'bm_occurrences' AND column_name = 'id'
  ) THEN
    DROP TABLE bm_occurrences CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS bm_occurrences (
  event_uid text NOT NULL REFERENCES bm_events(uid) ON DELETE CASCADE,
  start_time timestamptz NOT NULL,
  end_time timestamptz NOT NULL,
  date date NOT NULL,
  PRIMARY KEY (event_uid, start_time)
);

CREATE INDEX IF NOT EXISTS idx_bm_occurrences_event_uid ON bm_occurrences(event_uid);
CREATE INDEX IF NOT EXISTS idx_bm_occurrences_date ON bm_occurrences(date);

CREATE TABLE IF NOT EXISTS bm_sync_meta (
  key text PRIMARY KEY,
  value text NOT NULL
);

-- Ensure GPS columns are double precision (may have been created as text via MCP).
-- NULLIF handles empty strings that would fail the cast.
DO $$ BEGIN
  ALTER TABLE bm_art
    ALTER COLUMN gps_latitude TYPE double precision USING NULLIF(gps_latitude::text, '')::double precision,
    ALTER COLUMN gps_longitude TYPE double precision USING NULLIF(gps_longitude::text, '')::double precision;
EXCEPTION WHEN others THEN
  -- Already double precision or column doesn't exist — skip
  NULL;
END $$;

-- RLS: read-only for authenticated users
ALTER TABLE bm_camps ENABLE ROW LEVEL SECURITY;
ALTER TABLE bm_art ENABLE ROW LEVEL SECURITY;
ALTER TABLE bm_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE bm_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE bm_sync_meta ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "auth_read_bm_camps" ON bm_camps FOR SELECT USING (auth.role() = 'authenticated');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY "auth_read_bm_art" ON bm_art FOR SELECT USING (auth.role() = 'authenticated');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY "auth_read_bm_events" ON bm_events FOR SELECT USING (auth.role() = 'authenticated');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY "auth_read_bm_occurrences" ON bm_occurrences FOR SELECT USING (auth.role() = 'authenticated');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY "auth_read_bm_sync_meta" ON bm_sync_meta FOR SELECT USING (auth.role() = 'authenticated');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Publication for PowerSync replication (includes sync_meta for freshness checks)
DO $$ BEGIN
  CREATE PUBLICATION powersync FOR TABLE bm_camps, bm_art, bm_events, bm_occurrences, bm_sync_meta;
EXCEPTION WHEN duplicate_object THEN
  -- Publication exists; add each table individually (ignore if already a member)
  BEGIN ALTER PUBLICATION powersync ADD TABLE bm_camps; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION powersync ADD TABLE bm_art; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION powersync ADD TABLE bm_events; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION powersync ADD TABLE bm_occurrences; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION powersync ADD TABLE bm_sync_meta; EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;
