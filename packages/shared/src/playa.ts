/**
 * Official Burning Man API models and a bounded on-demand cache (ADR-118), backed by
 * @prokizzle/playa-data (ADR-140). This module keeps PlayaOS's function names, error
 * class and messages; the client, validation and cache come from the library.
 */
import {
  PlayaApiError,
  type PlayaArt,
  PlayaCache,
  type PlayaCamp,
  PlayaClient,
  type PlayaEvent,
  type PlayaResource,
  type PlayaResources,
  playaArtSchema,
  playaCampSchema,
  playaEventSchema,
  playaMutantVehicleSchema,
} from "@prokizzle/playa-data";

export type { PlayaArt, PlayaCamp, PlayaEvent, PlayaResource, PlayaResources };
export { playaArtSchema, playaCampSchema, playaEventSchema, playaMutantVehicleSchema };

export class BurningManApiError extends Error {
  override name = "BurningManApiError";
  constructor(
    message: string,
    /** The upstream HTTP status, when Burning Man answered with one. */
    readonly status?: number,
  ) {
    super(message);
  }
}

export interface PlayaData<T> {
  items: T[];
  source: "https://api.burningman.org";
  fetchedAt: string;
  stale: boolean;
}

const SOURCE = "https://api.burningman.org" as const;

export function currentBmYear(now = new Date()): number {
  return now.getUTCFullYear();
}

/**
 * Run a Burning Man read for the caller's year, or for the latest published year when it is omitted.
 *
 * Burning Man answers 404 for a year it has not published, which is normal for the first months of a
 * calendar year. Only that 404 moves an omitted year back, and only by one year. Every other failure,
 * and any failure for an explicit year, rejects. A published but empty year is an answer, not a
 * reason to go back. `read` must report the year it was given.
 */
export async function readBmYear<T>(year: number | undefined, read: (year: number) => Promise<T>): Promise<T> {
  if (year !== undefined) return read(year);
  const current = currentBmYear();
  try {
    return await read(current);
  } catch (error) {
    if (!(error instanceof BurningManApiError) || error.status !== 404) throw error;
    return read(current - 1);
  }
}

let cache: { key: string; cache: PlayaCache } | undefined;

/** The library does not cache failures, so an unpublished year would be requested on every call. */
const UNPUBLISHED_MS = 10 * 60 * 1000;
const unpublishedUntil = new Map<string, number>();

/** One cache per process, rebuilt if the API key changes. The key is read on every call. */
function getCache(): PlayaCache {
  const key = process.env.BURNING_MAN_API_KEY;
  if (!key) throw new BurningManApiError("Burning Man discovery is not configured");
  if (cache?.key !== key) {
    // Read the clock per call so fake timers in tests apply.
    cache = { key, cache: new PlayaCache(new PlayaClient({ apiKey: key }), { now: () => Date.now() }) };
  }
  return cache.cache;
}

/** The pre-library messages, which callers and tests match on. */
function toPlayaOsError(error: unknown, invalidInput: string): unknown {
  if (!(error instanceof PlayaApiError)) return error;
  switch (error.code) {
    case "invalid_input":
      return new BurningManApiError(invalidInput);
    case "unavailable":
      return new BurningManApiError(
        error.status ? `Burning Man API unavailable (${error.status})` : "Burning Man data unavailable",
        error.status,
      );
    case "too_large":
      return new BurningManApiError("Burning Man response exceeds cache limit");
    case "invalid_payload":
      return new BurningManApiError("Burning Man API returned an invalid resource/year payload");
    case "busy":
      return new BurningManApiError("Burning Man discovery is busy; retry shortly");
    default:
      return new BurningManApiError("Burning Man API request failed");
  }
}

export async function fetchPlayaResource<R extends PlayaResource>(
  resource: R,
  year: number,
): Promise<PlayaData<PlayaResources[R]>> {
  const playaCache = getCache();
  const key = `${resource}:${year}`;
  if ((unpublishedUntil.get(key) ?? 0) > Date.now()) {
    throw new BurningManApiError("Burning Man API unavailable (404)", 404);
  }
  try {
    const { items, fetchedAt, stale } = await playaCache.list(resource, year);
    return { items, source: SOURCE, fetchedAt, stale };
  } catch (error) {
    if (error instanceof PlayaApiError && error.status === 404) {
      unpublishedUntil.set(key, Date.now() + UNPUBLISHED_MS);
    }
    throw toPlayaOsError(error, "Invalid Burning Man year for this resource");
  }
}

/** Detail endpoints use a UID, not a caller-supplied URL or implicit current year. */
export async function fetchPlayaRecord<R extends PlayaResource>(resource: R, uid: string) {
  try {
    const { item, fetchedAt, stale } = await getCache().get(resource, uid);
    return { item, source: SOURCE, fetchedAt, stale };
  } catch (error) {
    throw toPlayaOsError(error, "Invalid Burning Man resource/UID");
  }
}

/** Test isolation; production caches live only for the lifetime of the process. */
export function __resetPlayaCaches(): void {
  cache = undefined;
  unpublishedUntil.clear();
}
