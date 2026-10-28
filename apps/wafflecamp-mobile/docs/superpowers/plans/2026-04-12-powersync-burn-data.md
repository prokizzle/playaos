# PowerSync for Burn Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace client-side BM API sync (broken — timeouts) with server-side fetch + PowerSync delta sync for offline-first Burn tab.

**Architecture:** Edge Function fetches BM API → writes to Supabase tables → PowerSync delta-syncs to all clients → client reads from local SQLite. Removes expo-sqlite + Drizzle, adds PowerSync as the only SQLite layer.

**Tech Stack:** Supabase (Postgres, Edge Functions), PowerSync (cloud free tier), React Native, TypeScript

**Spec:** `docs/superpowers/specs/2026-04-12-powersync-burn-data-design.md`

**Prerequisites (manual, before starting):**
1. Sign up for PowerSync cloud at powersync.com
2. Connect PowerSync to Supabase Postgres (after Task 1 migration is applied)
3. Store BM API key in Supabase Vault: `supabase secrets set BURNING_MAN_API_KEY=<key>`

---

## Task 1: Supabase Migration — BM Tables

**Files:**
- Create: `../waffles-admin-app/supabase/migrations/00233_bm_tables.sql`

- [ ] **Step 1: Write the migration**

Create `../waffles-admin-app/supabase/migrations/00233_bm_tables.sql` with the full SQL from the spec:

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

CREATE POLICY "auth_read_bm_camps" ON bm_camps FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "auth_read_bm_art" ON bm_art FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "auth_read_bm_events" ON bm_events FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "auth_read_bm_occurrences" ON bm_occurrences FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "auth_read_bm_sync_meta" ON bm_sync_meta FOR SELECT USING (auth.role() = 'authenticated');

-- Enable logical replication for PowerSync
ALTER TABLE bm_camps REPLICA IDENTITY FULL;
ALTER TABLE bm_art REPLICA IDENTITY FULL;
ALTER TABLE bm_events REPLICA IDENTITY FULL;
ALTER TABLE bm_occurrences REPLICA IDENTITY FULL;

-- Publication for PowerSync replication
CREATE PUBLICATION powersync FOR TABLE bm_camps, bm_art, bm_events, bm_occurrences;
```

- [ ] **Step 2: Apply migration via Supabase MCP**

Use `mcp__supabase__execute_sql` or `cd ../waffles-admin-app && supabase db push --local` to apply.

- [ ] **Step 3: Verify tables exist**

```sql
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public' AND table_name LIKE 'bm_%'
ORDER BY table_name;
```

Expected: `bm_art`, `bm_camps`, `bm_events`, `bm_occurrences`, `bm_sync_meta`

- [ ] **Step 4: Commit in admin app**

```bash
cd ../waffles-admin-app
git add supabase/migrations/00233_bm_tables.sql
git commit -m "feat: add BM data tables for PowerSync sync"
```

---

## Task 2: Edge Function — sync-burn-data

**Files:**
- Create: `../waffles-admin-app/supabase/functions/sync-burn-data/index.ts`

- [ ] **Step 1: Create the Edge Function**

Create `../waffles-admin-app/supabase/functions/sync-burn-data/index.ts`:

```typescript
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const BM_API_BASE = "https://api.burningman.org/api";
const PAGE_SIZE = 100;

interface BmCampRaw {
  uid: string;
  name?: string;
  description?: string;
  location_string?: string;
  landmark?: string;
  hometown?: string;
  url?: string;
  year?: number;
  images?: Array<{ thumbnail_url?: string }>;
}

interface BmArtRaw {
  uid: string;
  name?: string;
  description?: string;
  artist?: string;
  hometown?: string;
  location_string?: string;
  url?: string;
  donation_link?: string;
  year?: number;
  images?: Array<{ thumbnail_url?: string }>;
  location?: { gps_latitude?: number; gps_longitude?: number };
}

interface BmEventRaw {
  uid: string;
  title?: string;
  description?: string;
  event_type?: { label?: string; abbr?: string };
  hosted_by_camp?: string;
  located_at_art?: string;
  url?: string;
  all_day?: boolean;
  year?: number;
  occurrence_set?: Array<{ start_time: string; end_time: string }>;
}

async function fetchAllPages<T>(endpoint: string, year: number, apiKey: string): Promise<T[]> {
  const all: T[] = [];
  let page = 1;

  while (true) {
    const url = `${BM_API_BASE}/${endpoint}?year=${year}&page_size=${PAGE_SIZE}&page=${page}`;
    const res = await fetch(url, { headers: { "X-API-Key": apiKey } });

    if (!res.ok) {
      if (res.status === 404) break;
      throw new Error(`BM API ${endpoint} page ${page}: ${res.status}`);
    }

    const items = (await res.json()) as T[];
    if (items.length === 0) break;
    all.push(...items);
    if (items.length < PAGE_SIZE) break;
    page++;
  }

  return all;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const apiKey = Deno.env.get("BURNING_MAN_API_KEY");

    if (!apiKey) {
      return new Response(
        JSON.stringify({ success: false, error: "BURNING_MAN_API_KEY not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Determine year (param or current, fallback to previous if empty)
    const url = new URL(req.url);
    let year = parseInt(url.searchParams.get("year") ?? String(new Date().getFullYear()), 10);

    console.log(`Fetching BM data for year ${year}...`);

    // Fetch all entities
    let campsRaw = await fetchAllPages<BmCampRaw>("camp", year, apiKey);
    let artRaw = await fetchAllPages<BmArtRaw>("art", year, apiKey);
    let eventsRaw = await fetchAllPages<BmEventRaw>("event", year, apiKey);

    // Fallback to previous year if current year is empty
    if (campsRaw.length === 0 && artRaw.length === 0 && eventsRaw.length === 0) {
      const prevYear = year - 1;
      console.log(`No data for ${year}, trying ${prevYear}...`);
      year = prevYear;
      campsRaw = await fetchAllPages<BmCampRaw>("camp", year, apiKey);
      artRaw = await fetchAllPages<BmArtRaw>("art", year, apiKey);
      eventsRaw = await fetchAllPages<BmEventRaw>("event", year, apiKey);
    }

    if (campsRaw.length === 0 && artRaw.length === 0 && eventsRaw.length === 0) {
      return new Response(
        JSON.stringify({ success: true, year, counts: { camps: 0, art: 0, events: 0, occurrences: 0 }, message: "No data found" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Upsert camps
    if (campsRaw.length > 0) {
      const rows = campsRaw.map((c) => ({
        uid: c.uid,
        name: c.name ?? null,
        description: c.description ?? null,
        location_string: c.location_string ?? null,
        landmark: c.landmark ?? null,
        hometown: c.hometown ?? null,
        url: c.url ?? null,
        image_url: c.images?.[0]?.thumbnail_url ?? null,
        year,
      }));
      const { error } = await supabase.from("bm_camps").upsert(rows, { onConflict: "uid" });
      if (error) throw new Error(`Camps upsert failed: ${error.message}`);
    }

    // Upsert art
    if (artRaw.length > 0) {
      const rows = artRaw.map((a) => ({
        uid: a.uid,
        name: a.name ?? null,
        description: a.description ?? null,
        artist: a.artist ?? null,
        hometown: a.hometown ?? null,
        location_string: a.location_string ?? null,
        url: a.url ?? null,
        donation_link: a.donation_link ?? null,
        image_url: a.images?.[0]?.thumbnail_url ?? null,
        year,
        gps_latitude: a.location?.gps_latitude?.toString() ?? null,
        gps_longitude: a.location?.gps_longitude?.toString() ?? null,
      }));
      const { error } = await supabase.from("bm_art").upsert(rows, { onConflict: "uid" });
      if (error) throw new Error(`Art upsert failed: ${error.message}`);
    }

    // Upsert events + occurrences
    let occurrenceCount = 0;
    if (eventsRaw.length > 0) {
      const eventRows = eventsRaw.map((e) => ({
        uid: e.uid,
        title: e.title ?? null,
        description: e.description ?? null,
        event_type: e.event_type?.label ?? null,
        event_type_abbr: e.event_type?.abbr ?? null,
        hosted_by_camp: e.hosted_by_camp ?? null,
        located_at_art: e.located_at_art ?? null,
        url: e.url ?? null,
        all_day: e.all_day ?? false,
        year,
      }));
      const { error: eventError } = await supabase.from("bm_events").upsert(eventRows, { onConflict: "uid" });
      if (eventError) throw new Error(`Events upsert failed: ${eventError.message}`);

      // Delete existing occurrences for these events, then insert new ones
      const eventUids = eventsRaw.map((e) => e.uid);
      await supabase.from("bm_occurrences").delete().in("event_uid", eventUids);

      const occRows = eventsRaw.flatMap((e) =>
        (e.occurrence_set ?? []).map((occ) => ({
          event_uid: e.uid,
          start_time: occ.start_time,
          end_time: occ.end_time,
          date: occ.start_time.split("T")[0],
        })),
      );
      occurrenceCount = occRows.length;

      // Insert in batches of 500 (Supabase limit)
      for (let i = 0; i < occRows.length; i += 500) {
        const batch = occRows.slice(i, i + 500);
        const { error: occError } = await supabase.from("bm_occurrences").insert(batch);
        if (occError) throw new Error(`Occurrences insert batch ${i} failed: ${occError.message}`);
      }
    }

    // Update sync meta
    await supabase.from("bm_sync_meta").upsert([
      { key: "last_sync", value: new Date().toISOString() },
      { key: "year", value: String(year) },
    ], { onConflict: "key" });

    const counts = {
      camps: campsRaw.length,
      art: artRaw.length,
      events: eventsRaw.length,
      occurrences: occurrenceCount,
    };
    console.log("BM sync complete:", counts);

    return new Response(
      JSON.stringify({ success: true, year, counts }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    console.error("sync-burn-data error:", error);
    return new Response(
      JSON.stringify({ success: false, error: (error as Error).message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
```

- [ ] **Step 2: Deploy the Edge Function**

```bash
cd ../waffles-admin-app
supabase functions deploy sync-burn-data
```

- [ ] **Step 3: Test the Edge Function**

Call it via Supabase Dashboard or CLI:
```bash
supabase functions invoke sync-burn-data
```

Expected: Returns `{ success: true, year: 2025, counts: { camps: ~1100, art: ~300, events: ~3500, occurrences: ~15000 } }` (2025 data since 2026 hasn't dropped yet).

- [ ] **Step 4: Verify data in Supabase**

```sql
SELECT 'camps' as entity, count(*) FROM bm_camps
UNION ALL SELECT 'art', count(*) FROM bm_art
UNION ALL SELECT 'events', count(*) FROM bm_events
UNION ALL SELECT 'occurrences', count(*) FROM bm_occurrences;
```

- [ ] **Step 5: Commit in admin app**

```bash
cd ../waffles-admin-app
git add supabase/functions/sync-burn-data/index.ts
git commit -m "feat: add sync-burn-data Edge Function for BM API → Supabase"
```

---

## Task 3: PowerSync Schema + Connector

**Files:**
- Create: `lib/powersync/schema.ts`
- Create: `lib/powersync/connector.ts`
- Create: `lib/powersync/index.ts`
- Create: `lib/powersync/index.web.ts`

- [ ] **Step 1: Install PowerSync dependencies**

```bash
npx expo install @powersync/react-native @powersync/op-sqlite
npm install @azure/core-asynciterator-polyfill
```

Add polyfill to `babel.config.js` if not already present:
```javascript
plugins: [['@babel/plugin-transform-async-generator-functions']]
```

- [ ] **Step 2: Create PowerSync schema**

Create `lib/powersync/schema.ts`:

```typescript
import { column, Schema, Table } from '@powersync/react-native';

const bmCamps = new Table({
  uid: column.text,
  name: column.text,
  description: column.text,
  location_string: column.text,
  landmark: column.text,
  hometown: column.text,
  url: column.text,
  image_url: column.text,
  year: column.integer,
});

const bmArt = new Table({
  uid: column.text,
  name: column.text,
  description: column.text,
  artist: column.text,
  hometown: column.text,
  location_string: column.text,
  url: column.text,
  donation_link: column.text,
  image_url: column.text,
  year: column.integer,
  gps_latitude: column.text,
  gps_longitude: column.text,
});

const bmEvents = new Table({
  uid: column.text,
  title: column.text,
  description: column.text,
  event_type: column.text,
  event_type_abbr: column.text,
  hosted_by_camp: column.text,
  located_at_art: column.text,
  url: column.text,
  all_day: column.integer, // SQLite boolean
  year: column.integer,
});

const bmOccurrences = new Table({
  event_uid: column.text,
  start_time: column.text,
  end_time: column.text,
  date: column.text,
});

export const AppSchema = new Schema({
  bm_camps: bmCamps,
  bm_art: bmArt,
  bm_events: bmEvents,
  bm_occurrences: bmOccurrences,
});

export type Database = (typeof AppSchema)['types'];
```

- [ ] **Step 3: Create Supabase connector**

Create `lib/powersync/connector.ts`:

```typescript
import {
  AbstractPowerSyncDatabase,
  type PowerSyncBackendConnector,
  type PowerSyncCredentials,
} from '@powersync/react-native';
import { supabase } from '@/lib/supabase';

const POWERSYNC_URL = process.env.EXPO_PUBLIC_POWERSYNC_URL ?? '';

export class SupabaseConnector implements PowerSyncBackendConnector {
  async fetchCredentials(): Promise<PowerSyncCredentials> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Not authenticated');

    return {
      endpoint: POWERSYNC_URL,
      token: session.access_token,
    };
  }

  async uploadData(_database: AbstractPowerSyncDatabase): Promise<void> {
    // BM data is read-only — no client writes to sync back.
    // When we add shift writes later, implement upload logic here.
  }
}
```

- [ ] **Step 4: Create PowerSync client**

Create `lib/powersync/index.ts`:

```typescript
import '@azure/core-asynciterator-polyfill';
import { PowerSyncDatabase } from '@powersync/react-native';
import { AppSchema } from './schema';
import { SupabaseConnector } from './connector';

export const powerSync = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: 'wafflecamp.db' },
});

const connector = new SupabaseConnector();

export async function connectPowerSync(): Promise<void> {
  await powerSync.init();
  await powerSync.connect(connector);
}

export async function disconnectPowerSync(): Promise<void> {
  await powerSync.disconnect();
}

export { AppSchema } from './schema';
```

Create `lib/powersync/index.web.ts` (no-op stub):

```typescript
export const powerSync = null;
export async function connectPowerSync(): Promise<void> {}
export async function disconnectPowerSync(): Promise<void> {}
export { AppSchema } from './schema';
```

- [ ] **Step 5: Commit**

```bash
git add lib/powersync/ babel.config.js package.json
git commit -m "feat: add PowerSync schema, connector, and client for Burn data"
```

---

## Task 4: Rewrite Burn Hooks for PowerSync

**Files:**
- Modify: `hooks/use-burn-data.ts` — rewrite with PowerSync watched queries
- Modify: `hooks/use-burn-sync.ts` — simplify to Edge Function trigger

- [ ] **Step 1: Rewrite use-burn-data.ts**

Replace the entire file. Queries change from Drizzle ORM to PowerSync SQL:

```typescript
import { usePowerSyncWatchedQuery } from '@powersync/react-native';

// ---------------------------------------------------------------------------
// Types (same as before)
// ---------------------------------------------------------------------------

export interface BurnEventRow {
  uid: string;
  title: string | null;
  description: string | null;
  event_type: string | null;
  event_type_abbr: string | null;
  url: string | null;
  all_day: number | null;
  start_time: string;
  end_time: string;
  date: string;
  camp_name: string | null;
  camp_location: string | null;
  camp_uid: string | null;
}

export interface EventsByDate {
  date: string;
  label: string;
  events: BurnEventRow[];
}

export interface BurnQueryOptions {
  date?: string;
  search?: string;
}

function formatDateLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`);
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

function groupByDate(events: BurnEventRow[]): EventsByDate[] {
  const map = new Map<string, BurnEventRow[]>();
  for (const e of events) {
    const list = map.get(e.date) ?? [];
    list.push(e);
    map.set(e.date, list);
  }
  return Array.from(map.entries()).map(([date, items]) => ({
    date,
    label: formatDateLabel(date),
    events: items,
  }));
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export function useBurnEvents(options?: BurnQueryOptions) {
  const conditions: string[] = [];
  const params: string[] = [];

  if (options?.date) {
    conditions.push('o.date = ?');
    params.push(options.date);
  }
  if (options?.search) {
    conditions.push('(e.title LIKE ? OR e.description LIKE ? OR c.name LIKE ?)');
    const q = `%${options.search}%`;
    params.push(q, q, q);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const { data } = usePowerSyncWatchedQuery<BurnEventRow>(
    `SELECT e.uid, e.title, e.description, e.event_type, e.event_type_abbr,
            e.url, e.all_day, o.start_time, o.end_time, o.date,
            c.name AS camp_name, c.location_string AS camp_location, c.uid AS camp_uid
     FROM bm_occurrences o
     INNER JOIN bm_events e ON e.uid = o.event_uid
     LEFT JOIN bm_camps c ON c.uid = e.hosted_by_camp
     ${where}
     ORDER BY o.date ASC, o.start_time ASC`,
    params,
  );

  return { data: groupByDate(data ?? []), isLoading: false };
}

export function getTodayDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// ---------------------------------------------------------------------------
// Camps
// ---------------------------------------------------------------------------

export function useBurnCamps(search?: string) {
  const params: string[] = [];
  let where = '';
  if (search) {
    where = 'WHERE name LIKE ? OR description LIKE ? OR location_string LIKE ?';
    const q = `%${search}%`;
    params.push(q, q, q);
  }

  const { data } = usePowerSyncWatchedQuery(
    `SELECT * FROM bm_camps ${where} ORDER BY name ASC`,
    params,
  );
  return { data: data ?? [], isLoading: false };
}

// ---------------------------------------------------------------------------
// Art
// ---------------------------------------------------------------------------

export function useBurnArt(search?: string) {
  const params: string[] = [];
  let where = '';
  if (search) {
    where = 'WHERE name LIKE ? OR description LIKE ? OR artist LIKE ?';
    const q = `%${search}%`;
    params.push(q, q, q);
  }

  const { data } = usePowerSyncWatchedQuery(
    `SELECT * FROM bm_art ${where} ORDER BY name ASC`,
    params,
  );
  return { data: data ?? [], isLoading: false };
}
```

- [ ] **Step 2: Rewrite use-burn-sync.ts**

Replace the entire file. No more manual page-by-page fetching — just trigger the Edge Function:

```typescript
import { useState } from 'react';
import { usePowerSyncWatchedQuery } from '@powersync/react-native';
import { api } from '@/lib/api';
import { logger } from '@/lib/logger';
import { useToastStore } from '@/stores/toast-store';

export function useBurnSyncMeta() {
  const { data } = usePowerSyncWatchedQuery<{ key: string; value: string }>(
    'SELECT key, value FROM bm_sync_meta',
  );
  const map = Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
  return {
    lastSync: map.last_sync ?? null,
    year: map.year ? parseInt(map.year, 10) : null,
  };
}

export function useBurnRefresh() {
  const { showToast } = useToastStore();
  const [isPending, setIsPending] = useState(false);

  const refresh = async () => {
    try {
      setIsPending(true);
      const result = await api.post<{
        success: boolean;
        year: number;
        counts: { camps: number; art: number; events: number; occurrences: number };
      }>('/functions/v1/sync-burn-data', {});

      if (result.success) {
        showToast(
          'success',
          `Synced ${result.counts.events} events, ${result.counts.camps} camps, ${result.counts.art} art`,
        );
      }
    } catch (error) {
      logger.captureException(error, { context: 'burn-refresh' });
      showToast('error', 'Failed to refresh Burning Man data');
    } finally {
      setIsPending(false);
    }
  };

  return { refresh, isPending };
}
```

- [ ] **Step 3: Commit**

```bash
git add hooks/use-burn-data.ts hooks/use-burn-sync.ts
git commit -m "feat: rewrite burn hooks for PowerSync watched queries"
```

---

## Task 5: Initialize PowerSync in Auth Gate + Update BurnScene

**Files:**
- Modify: `components/auth-gate.tsx` — connect/disconnect PowerSync on auth change
- Modify: `app/(member)/index.tsx` — update BurnScene to use new hooks
- Modify: `.env` — add `EXPO_PUBLIC_POWERSYNC_URL`

- [ ] **Step 1: Connect PowerSync on auth**

In `components/auth-gate.tsx`, import and call PowerSync connect/disconnect:

```typescript
import { connectPowerSync, disconnectPowerSync } from '@/lib/powersync';
```

In the auth state change handler, after setting the session:
- On sign-in: call `connectPowerSync()`
- On sign-out: call `disconnectPowerSync()`

- [ ] **Step 2: Update BurnScene**

In `app/(member)/index.tsx`, replace the sync-related imports and UI:

Replace:
```typescript
import { useAutoSync, useBurnSync } from '@/hooks/use-burn-sync';
```
With:
```typescript
import { useBurnRefresh, useBurnSyncMeta } from '@/hooks/use-burn-sync';
```

Update `BurnScene` to use `useBurnSyncMeta()` and `useBurnRefresh()`:
- Show "Last updated: {date}" instead of sync progress bar
- "Refresh" button calls `refresh()` from `useBurnRefresh()`
- Remove `formatSyncStatus`, `getSyncProgress`, sync progress bar

- [ ] **Step 3: Add env var**

Add to `.env`:
```env
EXPO_PUBLIC_POWERSYNC_URL=https://your-instance.powersync.journeyapps.com
```

- [ ] **Step 4: Commit**

```bash
git add components/auth-gate.tsx 'app/(member)/index.tsx' .env
git commit -m "feat: connect PowerSync on auth, update BurnScene for new hooks"
```

---

## Task 6: Remove Old Burn DB Code + Dependencies

**Files:**
- Delete: `lib/burn-db/` (entire directory)
- Delete: `__mocks__/expo-sqlite.ts`
- Modify: `vitest.config.ts` — remove expo-sqlite alias and burn-db exclusion
- Modify: `package.json` — remove expo-sqlite, drizzle-orm, drizzle-kit
- Delete: burn-related test files that test the old sync (keep data hook tests, rewrite for new API)

- [ ] **Step 1: Delete old files**

```bash
rm -rf lib/burn-db/
rm -f __mocks__/expo-sqlite.ts
```

- [ ] **Step 2: Remove dependencies**

```bash
npm uninstall expo-sqlite drizzle-orm
npm uninstall -D drizzle-kit
```

- [ ] **Step 3: Update vitest.config.ts**

Remove the `expo-sqlite` alias from `resolve.alias` and `lib/burn-db/**` from coverage excludes.

- [ ] **Step 4: Remove EXPO_PUBLIC_BURNING_MAN_API_KEY from .env**

The BM API key now lives in Supabase Vault, not in the mobile app.

- [ ] **Step 5: Fix any broken imports**

Run `npx tsc --noEmit` and fix any files still importing from `@/lib/burn-db`.

- [ ] **Step 6: Update or remove burn-related tests**

Tests in `__tests__/hooks/use-burn-data.test.ts`, `use-burn-sync.test.ts`, `use-burn-favorites.test.ts` need to be rewritten or removed since they depend on the old Drizzle/expo-sqlite API.

- [ ] **Step 7: Run all tests**

```bash
npm test
```

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "chore: remove expo-sqlite + Drizzle, clean up old burn DB code"
```

---

## Task 7: EAS Build + Manual Verification

- [ ] **Step 1: Create EAS development build**

```bash
eas build --platform ios --profile development
eas build --platform android --profile development
```

This is required because `@powersync/op-sqlite` is a native dependency.

- [ ] **Step 2: Manual verification**

1. Open the app → Burn tab should show events/camps/art from PowerSync
2. Put device in airplane mode → Burn tab still shows all data (offline-first!)
3. Tap Refresh → triggers Edge Function, new data appears via delta sync
4. Check PowerSync dashboard → verify sync is working, data within free tier limits
5. Sign out → PowerSync disconnects
6. Sign in → PowerSync reconnects, data reappears

- [ ] **Step 3: Verify shift data** (if sync rules include shifts)

Switch to the shifts tab while offline — should show assigned shifts.
