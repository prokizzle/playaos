/**
 * Burning Man public data (events + art) from the BM public API.
 *
 * Single shared fetch + in-memory cache (1h TTL) using one platform-level
 * BURNING_MAN_API_KEY. Canonical home for BM reads — the anonymous gift-layer
 * endpoints, the member portal, and the tRPC API all consume it (PLA-848).
 *
 * API contract (verified live 2026-06-27; OpenAPI 3.1.0 CampModel added PLA-990):
 *  - Base `https://api.burningman.org/api` (no /v1), endpoints `/event`
 *    (singular), `/art`, and `/camp`, all requiring `?year=`.
 *  - Auth via the `X-API-Key` header (NOT `Authorization: apikey`).
 *  - Responses are validated with Zod (`playaEventSchema` / `playaArtSchema` /
 *    `playaCampSchema`) so shape drift surfaces in logs instead of silently
 *    corrupting callers. The ingest consumer (PLA-990) mirrors these schemas.
 *
 * Resilience contract:
 *  - Never throws — a missing key, non-OK response, network/parse error, or a
 *    fully-unrecognised payload degrades to a best-effort list (stale-if-
 *    available, else []).
 *  - Failures are NOT cached, so a transient error doesn't block retries for an
 *    hour; only successful, schema-valid responses are cached.
 *  - Concurrent cold-cache callers share one in-flight request (no thundering
 *    herd). Cached data is deeply frozen, so callers can never corrupt it.
 */

import { z } from "zod";

const BURNING_MAN_API_BASE = "https://api.burningman.org/api";
const CACHE_TTL_MS = 60 * 60 * 1000;

const occurrenceSchema = z
  .object({
    start_time: z.string(),
    end_time: z.string(),
  })
  .passthrough();

const eventTypeSchema = z
  .object({
    id: z.string().nullish(),
    label: z.string(),
    abbr: z.string().nullish(),
  })
  .passthrough();

export const playaEventSchema = z
  .object({
    uid: z.string(),
    event_id: z.number().nullish(),
    title: z.string(),
    slug: z.string().nullish(),
    description: z.string().nullish(),
    event_type: eventTypeSchema.nullish(),
    year: z.number(),
    occurrence_set: z.array(occurrenceSchema).default([]),
    hosted_by_camp: z.string().nullish(),
    located_at_art: z.string().nullish(),
    other_location: z.string().nullish(),
    print_description: z.string().nullish(),
    all_day: z.boolean().nullish(),
    check_location: z.boolean().nullish(),
    url: z.string().nullish(),
    contact: z.string().nullish(),
  })
  .passthrough();

const artLocationSchema = z
  .object({
    hour: z.number().nullish(),
    minute: z.number().nullish(),
    distance: z.number().nullish(),
    category: z.string().nullish(),
    gps_latitude: z.number().nullish(),
    gps_longitude: z.number().nullish(),
  })
  .passthrough();

const artImageSchema = z
  .object({
    thumbnail_url: z.string().nullish(),
    gallery_ref: z.string().nullish(),
  })
  .passthrough();

export const playaArtSchema = z
  .object({
    uid: z.string(),
    name: z.string(),
    year: z.number(),
    artist: z.string().nullish(),
    hometown: z.string().nullish(),
    description: z.string().nullish(),
    category: z.string().nullish(),
    program: z.string().nullish(),
    donation_link: z.string().nullish(),
    location: artLocationSchema.nullish(),
    location_string: z.string().nullish(),
    images: z.array(artImageSchema).nullish(),
    url: z.string().nullish(),
    contact_email: z.string().nullish(),
    guided_tours: z.boolean().nullish(),
    self_guided_tour_map: z.boolean().nullish(),
    needs_volunteers: z.boolean().nullish(),
  })
  .passthrough();

const campLocationSchema = z
  .object({
    frontage: z.string().nullish(),
    intersection: z.string().nullish(),
    intersection_type: z.string().nullish(),
    dimensions: z.string().nullish(),
    exact_location: z.string().nullish(),
  })
  .passthrough();

/** CampModel from https://api.burningman.org/openapi.json — used by live reads and PLA-990 ingest. */
export const playaCampSchema = z
  .object({
    uid: z.string(),
    name: z.string(),
    year: z.number(),
    url: z.string().nullish(),
    contact_email: z.string().nullish(),
    hometown: z.string().nullish(),
    description: z.string().nullish(),
    landmark: z.string().nullish(),
    accepting_campers: z.boolean().nullish(),
    location: campLocationSchema.nullish(),
    location_string: z.string().nullish(),
    images: z.array(artImageSchema).nullish(),
  })
  .passthrough();

export type PlayaEvent = z.infer<typeof playaEventSchema>;
export type PlayaArt = z.infer<typeof playaArtSchema>;
export type PlayaCamp = z.infer<typeof playaCampSchema>;

type ResourceKey = "events" | "art";

interface CacheEntry {
  data: unknown[];
  fetchedAt: number;
}

const PATHS: Record<ResourceKey, string> = { events: "/event", art: "/art" };
const SCHEMAS: Record<ResourceKey, z.ZodTypeAny> = { events: playaEventSchema, art: playaArtSchema };
const caches: Record<ResourceKey, CacheEntry | null> = { events: null, art: null };
const inflight: Record<ResourceKey, Promise<unknown[]> | null> = { events: null, art: null };

/** Structured one-line log for BM API problems — framework-agnostic (works in Hono + Next). */
function logBm(level: "warn" | "error", path: string, fields: Record<string, unknown>): void {
  const line = JSON.stringify({
    level,
    event: "burning_man_api",
    timestamp: new Date().toISOString(),
    path,
    ...fields,
  });
  if (level === "error") {
    // biome-ignore lint/suspicious/noConsole: structured external-API log, consumed in Vercel runtime logs.
    console.error(line);
  } else {
    // biome-ignore lint/suspicious/noConsole: structured external-API log, consumed in Vercel runtime logs.
    console.warn(line);
  }
}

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

/**
 * Fetch + validate one resource. Returns null on ANY failure (missing key,
 * non-OK, network/parse error, or a non-array / fully-invalid payload) so
 * failures are never cached. Items that individually fail schema validation are
 * dropped (and logged); the valid remainder is returned.
 */
async function fetchResource(key: ResourceKey): Promise<unknown[] | null> {
  const apiKey = process.env.BURNING_MAN_API_KEY;
  if (!apiKey) return null;

  const path = PATHS[key];
  const start = Date.now();
  try {
    const response = await fetch(`${BURNING_MAN_API_BASE}${path}?year=${new Date().getFullYear()}`, {
      headers: { "X-API-Key": apiKey, Accept: "application/json" },
    });
    const duration_ms = Date.now() - start;

    if (!response.ok) {
      logBm("warn", path, { status: response.status, duration_ms });
      return null;
    }

    const json = await response.json();
    if (!Array.isArray(json)) {
      logBm("error", path, { kind: "schema_mismatch", reason: "response is not an array", duration_ms });
      return null;
    }

    const schema = SCHEMAS[key];
    const valid: unknown[] = [];
    let dropped = 0;
    for (const item of json) {
      const parsed = schema.safeParse(item);
      if (parsed.success) valid.push(parsed.data);
      else dropped += 1;
    }

    // A non-empty payload where nothing validates means the shape drifted
    // wholesale — treat as a failure (don't cache it) so the next call retries.
    if (json.length > 0 && valid.length === 0) {
      logBm("error", path, { kind: "schema_mismatch", reason: "all items failed validation", count: json.length });
      return null;
    }
    if (dropped > 0) {
      logBm("warn", path, { kind: "schema_partial", dropped, total: json.length });
    }
    return valid;
  } catch (err) {
    logBm("error", path, {
      message: err instanceof Error ? err.message : String(err),
      duration_ms: Date.now() - start,
    });
    return null;
  }
}

async function refresh(key: ResourceKey): Promise<unknown[]> {
  try {
    const data = await fetchResource(key);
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
