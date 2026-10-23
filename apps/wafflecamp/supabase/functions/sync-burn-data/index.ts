import { legacyWriteFreezeResponse } from "../_shared/legacy-write-freeze.ts";

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  diffFromSnapshot,
  formatPushBody,
  isBootstrapSnapshot,
  type NewCounts,
  type PreSyncSnapshot,
  sumCounts,
} from "./diff.ts";

// This Edge Function uses dynamic table names.
type SupabaseClientType = SupabaseClient;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

// BM API base per OpenAPI spec (existing playa routes use older /api/v1)
const BM_API_BASE = "https://api.burningman.org/api";
const UPSERT_BATCH_SIZE = 500;
const SELECT_PAGE_SIZE = 1000;
const FETCH_TIMEOUT_MS = 30_000;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
// Known BM API endpoints — 404 on these means "no data for year", not "wrong path"
const KNOWN_ENDPOINTS = new Set(["camp", "art", "event"]);

// Distributed lock parameters. The lease is much longer than any realistic
// sync duration; if the function crashes mid-run, the lease expires and the
// next invocation can take over. Normal completion releases via `finally`.
const LOCK_KEY = "sync-burn-data";
// 30 minutes — comfortably exceeds the worst-case sync duration so a slow
// run never lets the lease expire mid-flight. A second invocation will
// wait at most this long for a crashed holder before taking over.
const LEASE_SECONDS = 1800;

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
  location?: {
    string?: string;
    gps_latitude?: number;
    gps_longitude?: number;
  };
  url?: string;
  donation_link?: string;
  year?: number;
  images?: Array<{ thumbnail_url?: string }>;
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

const jsonResponse = (
  body: Record<string, unknown>,
  status = 200,
  extraHeaders?: Record<string, string>,
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      ...extraHeaders,
    },
  });

const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const ISO_TIMEZONE_RE = /(?:Z|[+-]\d{2}:\d{2})$/;

/** Fetch all items from a BM API endpoint. The API returns the full dataset (no pagination). */
const fetchAll = async <T>(
  endpoint: string,
  year: number,
  apiKey: string,
): Promise<T[]> => {
  const url = `${BM_API_BASE}/${endpoint}?year=${year}`;
  const res = await fetch(url, {
    headers: { "X-API-Key": apiKey },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    if (res.status === 404 && KNOWN_ENDPOINTS.has(endpoint)) {
      console.warn(
        `BM API ${endpoint} returned 404 for year=${year} — treating as empty dataset`,
      );
      return [];
    }
    const body = await res.text().catch(() => "");
    throw new Error(
      `BM API ${endpoint}: ${res.status}${
        body ? ` — ${body.slice(0, 200)}` : ""
      }`,
    );
  }

  return (await res.json()) as T[];
};

/** Deduplicate rows by a key field, keeping the last occurrence. */
const dedupeByKey = (
  rows: Record<string, unknown>[],
  key: string,
): Record<string, unknown>[] => {
  const map = new Map<unknown, Record<string, unknown>>();
  for (const row of rows) {
    map.set(row[key], row);
  }
  return [...map.values()];
};

/** Upsert rows in batches to avoid PostgREST request-size limits. */
const batchUpsert = async (
  supabase: SupabaseClientType,
  table: string,
  rows: Record<string, unknown>[],
  onConflict: string,
): Promise<void> => {
  for (let i = 0; i < rows.length; i += UPSERT_BATCH_SIZE) {
    const batch = rows.slice(i, i + UPSERT_BATCH_SIZE);
    const { error } = await supabase.from(table).upsert(batch, { onConflict });
    if (error) {
      throw new Error(`${table} upsert batch ${i} failed: ${error.message}`);
    }
  }
};

const normalizeTimestampForKey = (value: string): string => {
  const parseTarget = ISO_TIMEZONE_RE.test(value) ? value : `${value}Z`;
  const millis = Date.parse(parseTarget);
  return Number.isNaN(millis) ? value : new Date(millis).toISOString();
};

const occurrenceKey = (eventUid: string, startTime: string): string =>
  `${eventUid}|${normalizeTimestampForKey(startTime)}`;

const selectYearRows = async (
  supabase: SupabaseClientType,
  table: string,
  columns: string,
  year: number,
): Promise<Record<string, unknown>[]> => {
  const rows: Record<string, unknown>[] = [];

  for (let from = 0;; from += SELECT_PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .eq("year", year)
      .order("uid")
      .range(from, from + SELECT_PAGE_SIZE - 1);

    if (error) {
      throw new Error(`Pre-sync ${table} snapshot failed: ${error.message}`);
    }

    const page = (data ?? []) as unknown as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < SELECT_PAGE_SIZE) break;
  }

  return rows;
};

const selectOccurrenceRows = async (
  supabase: SupabaseClientType,
  eventUids: string[],
): Promise<Record<string, unknown>[]> => {
  const rows: Record<string, unknown>[] = [];

  for (let i = 0; i < eventUids.length; i += 200) {
    const batch = eventUids.slice(i, i + 200);

    for (let from = 0;; from += SELECT_PAGE_SIZE) {
      const { data, error } = await supabase
        .from("bm_occurrences")
        .select("event_uid, start_time")
        .in("event_uid", batch)
        .order("event_uid")
        .order("start_time")
        .range(from, from + SELECT_PAGE_SIZE - 1);

      if (error) {
        throw new Error(
          `Pre-sync occurrences snapshot failed: ${error.message}`,
        );
      }

      const page = (data ?? []) as unknown as Record<string, unknown>[];
      rows.push(...page);
      if (page.length < SELECT_PAGE_SIZE) break;
    }
  }

  return rows;
};

/** Snapshot the set of UIDs currently in each table for the given year, before sync runs. */
const snapshotPreSync = async (
  supabase: SupabaseClientType,
  year: number,
): Promise<PreSyncSnapshot> => {
  const [campRows, artRows, eventRows] = await Promise.all([
    selectYearRows(supabase, "bm_camps", "uid", year),
    selectYearRows(supabase, "bm_art", "uid", year),
    selectYearRows(supabase, "bm_events", "uid", year),
  ]);

  const eventUids = new Set<string>(eventRows.map((r) => r.uid as string));

  const occurrenceKeys = new Set<string>();
  if (eventUids.size > 0) {
    for (const row of await selectOccurrenceRows(supabase, [...eventUids])) {
      occurrenceKeys.add(
        occurrenceKey(row.event_uid as string, row.start_time as string),
      );
    }
  }

  return {
    campUids: new Set(campRows.map((r) => r.uid as string)),
    artUids: new Set(artRows.map((r) => r.uid as string)),
    eventUids,
    occurrenceKeys,
  };
};

/**
 * Send a single aggregated push to every profile with an expo_push_token when new
 * current-year data appeared this sync. Best-effort: notification failure does NOT
 * fail the sync (logged + swallowed).
 */
const notifyNewBurnData = async (
  supabaseUrl: string,
  supabaseServiceKey: string,
  year: number,
  counts: NewCounts,
): Promise<void> => {
  if (sumCounts(counts) === 0) return;

  const body = {
    role: "all",
    title: "Playa update",
    body: formatPushBody(counts),
    category: "burn_data_sync",
    data: {
      year: String(year),
      camps: String(counts.camps),
      art: String(counts.art),
      events: String(counts.events),
      occurrences: String(counts.occurrences),
    },
  };

  try {
    const res = await fetch(
      `${supabaseUrl}/functions/v1/send-expo-notification`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${supabaseServiceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.warn(
        `Push notification failed: ${res.status} ${text.slice(0, 200)}`,
      );
    }
  } catch (err) {
    console.warn(`Push notification error: ${(err as Error).message}`);
  }
};

serve(async (req) => {
  // CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Only allow GET and POST
  if (req.method !== "GET" && req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405, {
      Allow: "GET, POST, OPTIONS",
    });
  }

  const frozen = legacyWriteFreezeResponse(Deno.env.get("LEGACY_WRITE_FREEZE"), corsHeaders);
  if (frozen) return frozen;

  try {
    // Validate required env vars before anything else
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const bmApiKey = Deno.env.get("BURNING_MAN_API_KEY");

    if (!supabaseUrl || !supabaseServiceKey || !supabaseAnonKey) {
      return jsonResponse({
        success: false,
        error: "Missing Supabase env vars",
      }, 500);
    }
    if (!bmApiKey) {
      return jsonResponse({
        success: false,
        error: "BURNING_MAN_API_KEY not configured",
      }, 500);
    }

    // Authenticate: cron secret (pg_cron/internal) or admin user JWT
    const syncCronSecret = Deno.env.get("SYNC_CRON_SECRET");
    const authHeader = req.headers.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonResponse({
        success: false,
        error: "Missing Authorization header",
      }, 401);
    }
    const token = authHeader.replace("Bearer ", "");

    // Service-role client for privileged writes
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Allow cron secret (used by pg_cron) or service role key, otherwise verify user JWT + admin role
    const isCronCall = token === supabaseServiceKey ||
      (syncCronSecret ? token === syncCronSecret : false);
    if (!isCronCall) {
      const authClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      const { data: { user }, error: authError } = await authClient.auth
        .getUser(token);
      if (authError || !user) {
        return jsonResponse({
          success: false,
          error: "Invalid or expired token",
        }, 401);
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .single();
      if (profileError) {
        console.error("Profile lookup failed:", profileError.message);
        return jsonResponse({
          success: false,
          error: "Failed to verify user role",
        }, 500);
      }
      if (
        !profile || (profile.role !== "admin" && profile.role !== "super_admin")
      ) {
        return jsonResponse(
          { success: false, error: "Admin access required" },
          403,
        );
      }
    }

    // Distributed lock: acquire a row in bm_sync_locks with a lease. Atomic
    // INSERT ... ON CONFLICT lets us take over an expired lease without races.
    // The lease is released in `finally` on normal completion, or expires on
    // its own (LEASE_SECONDS) if the holder crashes.
    const lockOwner = crypto.randomUUID();
    const { data: lockRow, error: lockError } = await supabase
      .rpc("try_acquire_sync_lock", {
        p_key: LOCK_KEY,
        p_owner: lockOwner,
        p_lease_seconds: LEASE_SECONDS,
      });

    if (lockError) {
      console.error("Lock acquisition error:", lockError.message);
      return jsonResponse({
        success: false,
        error: "Failed to acquire sync lock",
      }, 500);
    }

    const acquired = Array.isArray(lockRow) ? lockRow.length > 0 : !!lockRow;
    if (!acquired) {
      return jsonResponse({
        success: false,
        error: "Sync already in progress",
      }, 409);
    }

    try {
      // Best-effort observability marker. No longer used as the lock; the row in
      // bm_sync_locks is now the source of truth.
      // Kept inside the try so the finally release-lock always covers it — a
      // transient failure here must not leak the lock until the lease expires.
      await supabase.from("bm_sync_meta").upsert({
        key: "sync_started",
        value: new Date().toISOString(),
      }, { onConflict: "key" });

      // Validate year parameter
      const url = new URL(req.url);
      const yearParam = url.searchParams.get("year");
      const currentYear = new Date().getFullYear();
      let year = yearParam ? parseInt(yearParam, 10) : currentYear;

      if (!Number.isFinite(year) || year < MIN_YEAR || year > MAX_YEAR) {
        return jsonResponse({
          success: false,
          error: `Invalid year: must be between ${MIN_YEAR} and ${MAX_YEAR}`,
        }, 400);
      }

      console.log(`Fetching BM data for year ${year}...`);

      // Fetch camps, art, and events concurrently
      let [campsRaw, artRaw, eventsRaw] = await Promise.all([
        fetchAll<BmCampRaw>("camp", year, bmApiKey),
        fetchAll<BmArtRaw>("art", year, bmApiKey),
        fetchAll<BmEventRaw>("event", year, bmApiKey),
      ]);

      // Fallback to previous year if no data (guard against MIN_YEAR underflow)
      if (
        campsRaw.length === 0 && artRaw.length === 0 && eventsRaw.length === 0 &&
        year > MIN_YEAR
      ) {
        const prevYear = year - 1;
        console.log(`No data for ${year}, trying ${prevYear}...`);
        year = prevYear;
        [campsRaw, artRaw, eventsRaw] = await Promise.all([
          fetchAll<BmCampRaw>("camp", year, bmApiKey),
          fetchAll<BmArtRaw>("art", year, bmApiKey),
          fetchAll<BmEventRaw>("event", year, bmApiKey),
        ]);
      }

      if (
        campsRaw.length === 0 && artRaw.length === 0 && eventsRaw.length === 0
      ) {
        return jsonResponse({
          success: true,
          year,
          counts: { camps: 0, art: 0, events: 0, occurrences: 0 },
          newCounts: { camps: 0, art: 0, events: 0, occurrences: 0 },
          bootstrap: false,
          notified: false,
          message: "No data found",
        });
      }

      // Snapshot what we have in the DB for this year BEFORE upserting, so we can diff after.
      // Treat empty pre-snapshot as a bootstrap (skip push to avoid the "1,200 new camps" spam on first year roll-over).
      const preSnapshot = await snapshotPreSync(supabase, year);
      const isBootstrap = isBootstrapSnapshot(preSnapshot);

      // Upsert camps in batches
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
        await batchUpsert(supabase, "bm_camps", dedupeByKey(rows, "uid"), "uid");
      }

      // Upsert art in batches
      if (artRaw.length > 0) {
        const rows = artRaw.map((a) => ({
          uid: a.uid,
          name: a.name ?? null,
          description: a.description ?? null,
          artist: a.artist ?? null,
          hometown: a.hometown ?? null,
          location_string: a.location?.string ?? null,
          url: a.url ?? null,
          donation_link: a.donation_link ?? null,
          image_url: a.images?.[0]?.thumbnail_url ?? null,
          year,
          gps_latitude: a.location?.gps_latitude ?? null,
          gps_longitude: a.location?.gps_longitude ?? null,
        }));
        await batchUpsert(supabase, "bm_art", dedupeByKey(rows, "uid"), "uid");
      }

      // Upsert events + occurrences
      let occurrenceCount = 0;
      let occurrenceKeys: string[] = [];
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
        await batchUpsert(
          supabase,
          "bm_events",
          dedupeByKey(eventRows, "uid"),
          "uid",
        );

        // Delete existing occurrences in batches, then upsert new ones.
        // Admin-only endpoint — concurrent runs are not expected.
        const eventUids = eventsRaw.map((e) => e.uid);
        for (let i = 0; i < eventUids.length; i += 200) {
          const batch = eventUids.slice(i, i + 200);
          const { error: delError } = await supabase.from("bm_occurrences")
            .delete().in("event_uid", batch);
          if (delError) {
            throw new Error(
              `Occurrences delete batch ${i} failed: ${delError.message}`,
            );
          }
        }

        // Filter occurrences with valid ISO 8601 timestamps, dedupe by composite key
        const occMap = new Map<string, Record<string, unknown>>();
        for (const e of eventsRaw) {
          for (const occ of e.occurrence_set ?? []) {
            if (
              !ISO_DATETIME_RE.test(occ.start_time) ||
              !ISO_DATETIME_RE.test(occ.end_time)
            ) continue;
            const key = occurrenceKey(e.uid, occ.start_time);
            const dateMatch = occ.start_time.match(/^(\d{4}-\d{2}-\d{2})/);
            occMap.set(key, {
              event_uid: e.uid,
              start_time: occ.start_time,
              end_time: occ.end_time,
              date: dateMatch ? dateMatch[1] : occ.start_time.substring(0, 10),
            });
          }
        }
        const occRows = [...occMap.values()];
        occurrenceCount = occRows.length;
        occurrenceKeys = [...occMap.keys()];

        for (let i = 0; i < occRows.length; i += UPSERT_BATCH_SIZE) {
          const batch = occRows.slice(i, i + UPSERT_BATCH_SIZE);
          const { error: occError } = await supabase
            .from("bm_occurrences")
            .upsert(batch, { onConflict: "event_uid,start_time" });
          if (occError) {
            throw new Error(
              `Occurrences upsert batch ${i} failed: ${occError.message}`,
            );
          }
        }
      }

      // Persist sync metadata — fail if write fails
      const { error: metaError } = await supabase.from("bm_sync_meta").upsert(
        [
          { key: "last_sync", value: new Date().toISOString() },
          { key: "year", value: String(year) },
        ],
        { onConflict: "key" },
      );
      if (metaError) {
        throw new Error(`Sync meta update failed: ${metaError.message}`);
      }

      const counts = {
        camps: campsRaw.length,
        art: artRaw.length,
        events: eventsRaw.length,
        occurrences: occurrenceCount,
      };
      console.log("BM sync complete:", counts);

      // Diff post-sync vs pre-snapshot to count items truly new this sync (current year only).
      const newCounts: NewCounts = diffFromSnapshot(preSnapshot, {
        campUids: campsRaw.map((c) => c.uid),
        artUids: artRaw.map((a) => a.uid),
        eventUids: eventsRaw.map((e) => e.uid),
        occurrenceKeys,
      });

      // Push notification: only when something new appeared and we weren't bootstrapping the year.
      let pushed = false;
      if (
        !yearParam && year === currentYear && !isBootstrap &&
        sumCounts(newCounts) > 0
      ) {
        await notifyNewBurnData(supabaseUrl, supabaseServiceKey, year, newCounts);
        pushed = true;
      }
      console.log("BM sync diff:", { isBootstrap, newCounts, pushed });

      return jsonResponse({
        success: true,
        year,
        counts,
        newCounts,
        bootstrap: isBootstrap,
        notified: pushed,
      });
    } finally {
      // Release the lock so the next invocation can proceed. Best-effort: if
      // this fails (e.g. transient network), the lease will expire on its own.
      try {
        await supabase.rpc("release_sync_lock", {
          p_key: LOCK_KEY,
          p_owner: lockOwner,
        });
      } catch (releaseErr) {
        console.warn(
          "Failed to release sync lock:",
          (releaseErr as Error).message,
        );
      }
    }
  } catch (error) {
    console.error("sync-burn-data error:", error);
    return jsonResponse(
      { success: false, error: (error as Error).message },
      500,
    );
  }
});
