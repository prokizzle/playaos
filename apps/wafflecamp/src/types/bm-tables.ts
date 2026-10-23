/**
 * Type definitions for bm_* tables (Burning Man data).
 *
 * These tables are defined in migration 00234_bm_tables.sql but may not yet
 * appear in the generated database.ts until `pnpm db:types` is run against
 * a database that has the migration applied.  The interfaces below are
 * manually maintained and cast onto untyped query results — they are not
 * compiler-verified against the DB schema.
 */

export interface BmArtRow {
  uid: string;
  name: string | null;
  description: string | null;
  artist: string | null;
  hometown: string | null;
  location_string: string | null;
  url: string | null;
  donation_link: string | null;
  image_url: string | null;
  year: number;
  gps_latitude: number | null;
  gps_longitude: number | null;
}

export interface BmCampRow {
  uid: string;
  name: string | null;
  description: string | null;
  location_string: string | null;
  landmark: string | null;
  hometown: string | null;
  url: string | null;
  image_url: string | null;
  year: number;
}

export interface BmEventRow {
  uid: string;
  title: string | null;
  description: string | null;
  event_type: string | null;
  event_type_abbr: string | null;
  hosted_by_camp: string | null;
  located_at_art: string | null;
  url: string | null;
  all_day: boolean | null;
  year: number;
}

export interface BmOccurrenceRow {
  event_uid: string;
  start_time: string;
  end_time: string;
  date: string;
}

export interface BmSyncMetaRow {
  key: string;
  value: string;
}
