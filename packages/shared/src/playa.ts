/** Validated official Burning Man API models and bounded on-demand cache (ADR-118). */
import { z } from "zod";

const occurrenceSchema = z.object({
  start_time: z.string().nullable(),
  end_time: z.string().nullable(),
});

const eventTypeSchema = z.object({
  id: z.string().nullish(),
  label: z.string().nullable(),
  abbr: z.string().nullish(),
});

export const playaEventSchema = z.object({
  uid: z.string(),
  event_id: z.number().nullish(),
  title: z.string(),
  slug: z.string().nullish(),
  description: z.string().nullish(),
  event_type: eventTypeSchema.nullish(),
  year: z.number(),
  occurrence_set: z
    .array(occurrenceSchema)
    .nullish()
    .transform((items) => items ?? []),
  hosted_by_camp: z.string().nullish(),
  located_at_art: z.string().nullish(),
  other_location: z.string().nullish(),
  print_description: z.string().nullish(),
  all_day: z.boolean().nullish(),
  check_location: z.boolean().nullish(),
  url: z.string().nullish(),
  contact: z.string().nullish(),
});

const artLocationSchema = z.object({
  hour: z.number().nullish(),
  minute: z.number().nullish(),
  distance: z.number().nullish(),
  category: z.string().nullish(),
  gps_latitude: z.number().nullish(),
  gps_longitude: z.number().nullish(),
});

const artImageSchema = z.object({
  thumbnail_url: z.string().nullish(),
  gallery_ref: z.string().nullish(),
});

export const playaArtSchema = z.object({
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
});

const campLocationSchema = z.object({
  frontage: z.string().nullish(),
  intersection: z.string().nullish(),
  intersection_type: z.string().nullish(),
  dimensions: z.string().nullish(),
  exact_location: z.string().nullish(),
});

/** CampModel from https://api.burningman.org/openapi.json — used by live reads and PLA-990 ingest. */
export const playaCampSchema = z.object({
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
});

export const playaMutantVehicleSchema = z.object({
  uid: z.string(),
  name: z.string(),
  year: z.number(),
  url: z.string().nullish(),
  donation_link: z.string().nullish(),
  contact_email: z.string().nullish(),
  hometown: z.string().nullish(),
  description: z.string().nullish(),
  artist: z.string().nullish(),
  images: z.array(artImageSchema).nullish(),
  tags: z.array(z.string()).default([]),
});

export type PlayaEvent = z.infer<typeof playaEventSchema>;
export type PlayaArt = z.infer<typeof playaArtSchema>;
export type PlayaCamp = z.infer<typeof playaCampSchema>;

export class BurningManApiError extends Error {
  override name = "BurningManApiError";
}

export interface PlayaResources {
  event: PlayaEvent;
  art: PlayaArt;
  camp: PlayaCamp;
  mv: z.infer<typeof playaMutantVehicleSchema>;
}
export type PlayaResource = keyof PlayaResources;
export interface PlayaData<T> {
  items: T[];
  source: "https://api.burningman.org";
  fetchedAt: string;
  stale: boolean;
}
interface CacheEntry {
  items: unknown[];
  fetchedAt: number;
  bytes: number;
  retryAt: number;
}
const FRESH_MS = 60 * 60 * 1000;
const MAX_AGE_MS = 24 * FRESH_MS;
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const MAX_CACHE_BYTES = 32 * 1024 * 1024;
const MAX_ENTRIES = 6;
const cache = new Map<string, CacheEntry>();
const pending = new Map<string, Promise<CacheEntry>>();
const schemas = { event: playaEventSchema, art: playaArtSchema, camp: playaCampSchema, mv: playaMutantVehicleSchema };
const minYears: Record<PlayaResource, number> = { event: 2009, art: 2015, camp: 2015, mv: 2026 };

export function currentBmYear(now = new Date()): number {
  return now.getUTCFullYear();
}

async function download(resource: PlayaResource, lookup: number | string): Promise<CacheEntry> {
  const detail = typeof lookup === "string";
  const key = process.env.BURNING_MAN_API_KEY;
  if (!key) throw new BurningManApiError("Burning Man discovery is not configured");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(
      `https://api.burningman.org/api/${resource}${detail ? `/${encodeURIComponent(lookup)}` : `?year=${lookup}`}`,
      {
        headers: { "X-API-Key": key, Accept: "application/json" },
        signal: controller.signal,
        redirect: "error",
        cache: "no-store",
      },
    );
    if (detail && response.status === 404) {
      await response.body?.cancel();
      return { items: [], fetchedAt: Date.now(), bytes: 0, retryAt: 0 };
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new BurningManApiError(`Burning Man API unavailable (${response.status})`);
    }
    if (Number(response.headers.get("content-length")) > MAX_RESPONSE_BYTES) {
      await response.body?.cancel();
      throw new BurningManApiError("Burning Man response exceeds cache limit");
    }
    const reader = response.body?.getReader();
    if (!reader) throw new BurningManApiError("Burning Man API returned no body");
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new BurningManApiError("Burning Man response exceeds cache limit");
      }
      chunks.push(value);
    }
    const buffer = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      buffer.set(chunk, offset);
      offset += chunk.length;
    }
    const payload: unknown = JSON.parse(new TextDecoder().decode(buffer));
    const parsed = z.array(schemas[resource]).safeParse(detail ? [payload] : payload);
    if (
      !parsed.success ||
      parsed.data.some((item) =>
        detail
          ? item.uid !== lookup || !Number.isInteger(item.year) || item.year < minYears[resource] || item.year > 2100
          : item.year !== lookup,
      )
    ) {
      throw new BurningManApiError("Burning Man API returned an invalid resource/year payload");
    }
    return {
      items: [...new Map(parsed.data.map((item) => [item.uid, item])).values()],
      fetchedAt: Date.now(),
      bytes,
      retryAt: 0,
    };
  } catch (error) {
    // Never expose upstream response bodies, fetch URLs or credentials.
    if (error instanceof BurningManApiError) throw error;
    throw new BurningManApiError("Burning Man API request failed");
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPlayaResource<R extends PlayaResource>(
  resource: R,
  year: number,
): Promise<PlayaData<PlayaResources[R]>> {
  if (!(resource in schemas) || !Number.isInteger(year) || year < minYears[resource] || year > 2100) {
    throw new BurningManApiError("Invalid Burning Man year for this resource");
  }
  return fetchCached(resource, year);
}

/** Detail endpoints use a UID, not a caller-supplied URL or implicit current year. */
export async function fetchPlayaRecord<R extends PlayaResource>(resource: R, uid: string) {
  if (!(resource in schemas) || !/^[A-Za-z0-9_-]{1,200}$/.test(uid) || (resource !== "event" && uid.length !== 18)) {
    throw new BurningManApiError("Invalid Burning Man resource/UID");
  }
  const { items, ...status } = await fetchCached(resource, uid);
  return { item: items[0] ?? null, ...status };
}

async function fetchCached<R extends PlayaResource>(
  resource: R,
  lookup: number | string,
): Promise<PlayaData<PlayaResources[R]>> {
  const key = `${resource}:${typeof lookup === "number" ? "year" : "uid"}:${lookup}`;
  const old = cache.get(key);
  const age = old ? Date.now() - old.fetchedAt : Number.POSITIVE_INFINITY;
  let entry = old;
  let stale = age >= FRESH_MS;
  if (!old || (stale && !(age < MAX_AGE_MS && old.retryAt > Date.now()))) {
    try {
      let flight = pending.get(key);
      if (!flight) {
        if (pending.size >= MAX_ENTRIES) throw new BurningManApiError("Burning Man discovery is busy; retry shortly");
        flight = download(resource, lookup)
          .then((next) => {
            cache.delete(key);
            while (
              cache.size >= MAX_ENTRIES ||
              [...cache.values()].reduce((sum, item) => sum + item.bytes, 0) + next.bytes > MAX_CACHE_BYTES
            ) {
              const oldest = cache.keys().next().value;
              if (oldest === undefined) break;
              cache.delete(oldest);
            }
            cache.set(key, next);
            return next;
          })
          .finally(() => pending.delete(key));
        pending.set(key, flight);
      }
      entry = await flight;
      stale = false;
    } catch (error) {
      if (!old || Date.now() - old.fetchedAt >= MAX_AGE_MS) throw error;
      old.retryAt = Date.now() + 30_000;
      entry = old;
      stale = true;
    }
  }
  if (!entry) throw new BurningManApiError("Burning Man data unavailable");
  return {
    items: structuredClone(entry.items) as PlayaResources[R][],
    source: "https://api.burningman.org",
    fetchedAt: new Date(entry.fetchedAt).toISOString(),
    stale,
  };
}

/** Test isolation; production caches live only for the lifetime of the process. */
export function __resetPlayaCaches(): void {
  cache.clear();
  pending.clear();
}
