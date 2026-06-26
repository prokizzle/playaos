/**
 * Burning Man public data (events + art) from the BM public API.
 *
 * Single shared fetch + in-memory cache (1h TTL) using one platform-level
 * BURNING_MAN_API_KEY. Canonical home for BM reads — the anonymous gift-layer
 * endpoints use it; portal's per-surface copies migrate here in PLA-848.
 *
 * Resilience contract:
 *  - Never throws — a missing key, non-OK response, or network/parse error
 *    degrades to a best-effort list (stale-if-available, else []).
 *  - Failures are NOT cached, so a transient error doesn't block retries for an
 *    hour; only successful responses (even a legitimately empty []) are cached.
 *  - Concurrent cold-cache callers share one in-flight request (no thundering
 *    herd). Cached data is deeply frozen, so callers can never corrupt it.
 */

const BURNING_MAN_API_BASE = "https://api.burningman.org/api/v1";
const CACHE_TTL_MS = 60 * 60 * 1000;

export interface PlayaEvent {
  id: string;
  title: string;
  description: string | null;
  event_type: string | null;
  year: number;
  occurrence_set: Array<{ start_time: string; end_time: string }>;
  hosted_by_camp: string | null;
  located_at_art: string | null;
  url: string | null;
  contact: string | null;
}

export interface PlayaArt {
  id: string;
  name: string;
  artist: string | null;
  description: string | null;
  year: number;
  location: {
    hour: number | null;
    minute: number | null;
    distance: number | null;
    string: string | null;
  } | null;
  images: Array<{ thumbnail_url: string | null }>;
  url: string | null;
  contact: string | null;
}

type ResourceKey = "events" | "art";

interface CacheEntry {
  data: unknown[];
  fetchedAt: number;
}

const PATHS: Record<ResourceKey, string> = { events: "/events", art: "/art" };
const caches: Record<ResourceKey, CacheEntry | null> = { events: null, art: null };
const inflight: Record<ResourceKey, Promise<unknown[]> | null> = { events: null, art: null };

/** Recursively freeze cached data so callers can never mutate the shared cache. */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
}

/** Fetch from the BM API. Returns null on ANY failure so failures are never cached. */
async function fetchResource(path: string): Promise<unknown[] | null> {
  const apiKey = process.env.BURNING_MAN_API_KEY;
  if (!apiKey) return null;

  try {
    const response = await fetch(`${BURNING_MAN_API_BASE}${path}?year=${new Date().getFullYear()}`, {
      headers: { Authorization: `apikey ${apiKey}`, Accept: "application/json" },
    });
    if (!response.ok) return null;
    // Guard against a non-array 200 payload (e.g. an error envelope) — caching a
    // non-array would later make the spread in load() throw ("not iterable").
    const json = await response.json();
    return Array.isArray(json) ? (json as unknown[]) : null;
  } catch {
    return null;
  }
}

async function refresh(key: ResourceKey): Promise<unknown[]> {
  try {
    const data = await fetchResource(PATHS[key]);
    if (data !== null) {
      const frozen = deepFreeze(data);
      caches[key] = { data: frozen, fetchedAt: Date.now() };
      return frozen;
    }
    // Failure: serve the last good data if we have any, else empty. Don't cache.
    return caches[key]?.data ?? [];
  } finally {
    inflight[key] = null;
  }
}

async function load<T>(key: ResourceKey): Promise<T[]> {
  const fresh = caches[key];
  if (fresh && Date.now() - fresh.fetchedAt < CACHE_TTL_MS) {
    return fresh.data as T[];
  }
  // Share one in-flight request across concurrent cold-cache callers.
  let pending = inflight[key];
  if (!pending) {
    pending = refresh(key);
    inflight[key] = pending;
  }
  return (await pending) as T[];
}

export function fetchPlayaEvents(): Promise<PlayaEvent[]> {
  return load<PlayaEvent>("events");
}

export function fetchPlayaArt(): Promise<PlayaArt[]> {
  return load<PlayaArt>("art");
}

/** Test seam: clear the in-memory caches + in-flight requests between cases. */
export function __resetPlayaCaches(): void {
  caches.events = null;
  caches.art = null;
  inflight.events = null;
  inflight.art = null;
}
