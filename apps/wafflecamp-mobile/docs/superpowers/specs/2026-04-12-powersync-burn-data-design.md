# PowerSync for Burn Data

**Date:** 2026-04-12
**Status:** Approved
**Scope:** Replace client-side BM API sync with server-side fetch + PowerSync delta sync for offline-first Burn tab

## Context

The Burn tab shows ~5,000+ Burning Man records (camps, art, events, occurrences). Currently each client fetches directly from the BM API, which times out and loses all progress. We're replacing this with:

1. Server-side fetch (Edge Function) that writes BM data to Supabase tables
2. PowerSync (free tier cloud) that delta-syncs those tables to all clients
3. Client reads from PowerSync's local SQLite — offline-first, instant

This also removes `expo-sqlite` and `drizzle-orm` as dependencies since PowerSync replaces them.

Shift data is also included in the PowerSync sync rules for offline access at Burning Man.

## Backend: Supabase Tables

### Migration: `00233_bm_tables.sql`

```sql
CREATE TABLE bm_camps (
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

CREATE TABLE bm_art (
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
  gps_latitude text,
  gps_longitude text
);

CREATE TABLE bm_events (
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

CREATE TABLE bm_occurrences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_uid text NOT NULL REFERENCES bm_events(uid) ON DELETE CASCADE,
  start_time text NOT NULL,
  end_time text NOT NULL,
  date text NOT NULL
);

CREATE INDEX idx_bm_occurrences_event_uid ON bm_occurrences(event_uid);
CREATE INDEX idx_bm_occurrences_date ON bm_occurrences(date);

CREATE TABLE bm_sync_meta (
  key text PRIMARY KEY,
  value text NOT NULL
);

-- RLS: read-only for authenticated users
ALTER TABLE bm_camps ENABLE ROW LEVEL SECURITY;
ALTER TABLE bm_art ENABLE ROW LEVEL SECURITY;
ALTER TABLE bm_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE bm_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE bm_sync_meta ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read BM data"
  ON bm_camps FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "Authenticated users can read BM data"
  ON bm_art FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "Authenticated users can read BM data"
  ON bm_events FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "Authenticated users can read BM data"
  ON bm_occurrences FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "Authenticated users can read BM sync meta"
  ON bm_sync_meta FOR SELECT USING (auth.role() = 'authenticated');

-- Enable logical replication for PowerSync
ALTER TABLE bm_camps REPLICA IDENTITY FULL;
ALTER TABLE bm_art REPLICA IDENTITY FULL;
ALTER TABLE bm_events REPLICA IDENTITY FULL;
ALTER TABLE bm_occurrences REPLICA IDENTITY FULL;
```

## Backend: Edge Function `sync-burn-data`

**Location:** `../waffles-admin-app/supabase/functions/sync-burn-data/index.ts`

### Behavior
1. Accepts optional `year` query parameter (defaults to current year)
2. Fetches all pages from BM API for camps (`/api/camp`), art (`/api/art`), events (`/api/event`)
3. If current year returns empty for all 3 entities, retries with `year - 1`
4. Upserts all records into Supabase tables by `uid` (using service role client)
5. For events: extracts `occurrence_set` and writes to `bm_occurrences` (delete + insert per event)
6. Updates `bm_sync_meta` with `last_sync` timestamp and `year`
7. Returns JSON: `{ success: true, year, counts: { camps, art, events, occurrences } }`

### API Key
The BM API key is stored in Supabase Vault secrets (`BURNING_MAN_API_KEY`), not in the mobile app. This removes the `EXPO_PUBLIC_BURNING_MAN_API_KEY` env var from the mobile build.

### Pagination
The BM API returns 100 items per page. The function fetches pages sequentially until an empty page or 404. No timeout concern since Edge Functions run server-side with generous limits (up to 150s on free tier, configurable on Pro).

### Trigger
- Manual: admin calls via Supabase Dashboard or admin app button
- Cron: Supabase pg_cron, weekly check starting July (optional)

## PowerSync Configuration

### Service: PowerSync Cloud (Free Tier)
- 2GB synced data/month (BM data is ~5MB — well within limits)
- 50 concurrent connections (camp has ~100 members — fine with typical concurrency)
- Sign up at powersync.com, connect to Supabase Postgres

### Sync Rules (YAML)

```yaml
bucket_definitions:
  burn_data:
    parameters: SELECT token->>'sub' AS user_id
    data:
      - SELECT * FROM bm_camps
      - SELECT * FROM bm_art
      - SELECT * FROM bm_events
      - SELECT * FROM bm_occurrences

  member_shifts:
    parameters: SELECT token->>'sub' AS user_id
    data:
      - SELECT * FROM shifts WHERE user_id = bucket.user_id
```

All BM data syncs to all authenticated users (public dataset). Shifts are scoped to the user.

### Supabase Setup for PowerSync
1. Enable logical replication: `ALTER SYSTEM SET wal_level = logical;`
2. Create PowerSync role with replication + read-only privileges
3. Create publication: `CREATE PUBLICATION powersync FOR TABLE bm_camps, bm_art, bm_events, bm_occurrences, shifts;`

## Client: PowerSync Integration

### Dependencies

**Add:**
- `@powersync/react-native`
- `@powersync/op-sqlite`
- `@azure/core-asynciterator-polyfill` (for watched queries)

**Remove:**
- `expo-sqlite`
- `drizzle-orm`
- `drizzle-kit` (dev)

### New Files

#### `lib/powersync/schema.ts`
PowerSync schema definition with typed tables matching the Supabase schema. PowerSync uses its own schema format (not Drizzle).

```typescript
import { column, Schema, Table } from '@powersync/react-native';

const bmCamps = new Table({ uid: column.text, name: column.text, ... }, { indexes: {} });
const bmArt = new Table({ ... });
const bmEvents = new Table({ ... });
const bmOccurrences = new Table({ uid: column.text, event_uid: column.text, ... });
const shifts = new Table({ ... });

export const schema = new Schema({ bm_camps: bmCamps, bm_art: bmArt, bm_events: bmEvents, bm_occurrences: bmOccurrences, shifts });
```

#### `lib/powersync/client.ts`
PowerSync database instance + Supabase backend connector.

```typescript
import { PowerSyncDatabase } from '@powersync/react-native';
import { schema } from './schema';

export const db = new PowerSyncDatabase({ schema, database: { dbFilename: 'wafflecamp.db' } });
```

The connector handles:
- `fetchCredentials()` — returns PowerSync endpoint URL + Supabase JWT token
- `uploadData()` — no-op for read-only BM data. For shifts (if write needed later), would upload to Supabase.

#### `lib/powersync/client.web.ts`
No-op stub for web platform (same pattern as current `lib/burn-db/client.web.ts`).

### Modified Files

#### `hooks/use-burn-data.ts`
Replace Drizzle queries with PowerSync watched queries:

```typescript
import { usePowerSyncWatchedQuery } from '@powersync/react-native';

export function useBurnCamps(search?: string) {
  return usePowerSyncWatchedQuery(
    `SELECT * FROM bm_camps WHERE name LIKE ? ORDER BY name`,
    [`%${search ?? ''}%`]
  );
}
```

#### `hooks/use-burn-sync.ts`
Simplify dramatically. PowerSync handles sync automatically. The hook becomes:
- `useBurnSyncStatus()` — reads `bm_sync_meta` to show "Last updated" timestamp
- `triggerBurnRefresh()` — calls the `sync-burn-data` Edge Function to re-fetch from BM API

No more manual sync progress, no more `fetchAllPages`, no more timeouts.

#### `app/(member)/index.tsx` — BurnScene
- Remove sync progress bar (PowerSync syncs in background)
- Show "Last updated: Aug 4, 2026" from sync meta
- Keep manual "Refresh" button that triggers the Edge Function
- Queries read from PowerSync's local SQLite (same UI, different data source)

### Files Removed
- `lib/burn-db/` — entire directory (sync.ts, client.ts, client.web.ts, schema.ts, index.ts)
- `__mocks__/expo-sqlite.ts` — no longer needed
- Vitest alias for `expo-sqlite` in `vitest.config.ts`

### App Initialization
In `app/_layout.tsx` or `components/auth-gate.tsx`, initialize PowerSync and connect:

```typescript
import { db } from '@/lib/powersync/client';

// On auth state change, connect PowerSync
useEffect(() => {
  if (session) {
    db.connect(new SupabaseConnector(session));
  } else {
    db.disconnect();
  }
}, [session]);
```

### EAS Build Required
PowerSync's native SQLite driver (`@powersync/op-sqlite`) requires a native build. This is a one-time EAS build. Subsequent updates can still be OTA.

## Testing

- Unit tests for PowerSync schema definition
- Unit tests for the Supabase connector (mock PowerSync)
- Integration: Edge Function correctly fetches and upserts BM data
- Manual: Burn tab shows data after PowerSync initial sync
- Manual: Put device in airplane mode — Burn tab still shows all data
- Manual: Trigger Edge Function refresh — new data appears via delta sync
- Manual: Shift data available offline

## Migration Path

1. Create Supabase tables + RLS + replication (migration 00233)
2. Deploy Edge Function `sync-burn-data`
3. Run Edge Function to populate tables with current (or previous year) BM data
4. Set up PowerSync cloud account, connect to Supabase, deploy sync rules
5. Replace client-side code (remove expo-sqlite/Drizzle, add PowerSync)
6. EAS build with new native dependencies
7. Test: verify Burn tab works with PowerSync data
8. Remove `EXPO_PUBLIC_BURNING_MAN_API_KEY` from mobile .env (now server-side only)
