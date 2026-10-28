/**
 * Mapbox Geocoding API v5 client.
 *
 * Reads token from `EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN`. Throws typed errors so
 * callers (e.g. `CityAutocompleteField`) can degrade gracefully:
 *  - `MapboxAuthError` → free-form input (no autocomplete)
 *  - `MapboxNetworkError` → free-form input (no autocomplete)
 *
 * In tests, `vitest.config.ts` aliases this module to `__mocks__/mapbox.ts`,
 * which provides deterministic fixtures and bypasses real fetch.
 */

export interface MapboxFeature {
  text: string;
  place_name: string;
  center: [number, number];
}

export interface MapboxResponse {
  features: MapboxFeature[];
}

export class MapboxAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MapboxAuthError';
  }
}

export class MapboxNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MapboxNetworkError';
  }
}

const ENDPOINT = 'https://api.mapbox.com/geocoding/v5/mapbox.places';

export async function geocodePlaces(query: string): Promise<MapboxResponse> {
  const token = process.env.EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN;
  if (!token) throw new MapboxAuthError('Missing EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN');

  const url = `${ENDPOINT}/${encodeURIComponent(
    query,
  )}.json?types=place&autocomplete=true&limit=5&access_token=${token}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  let res: Response;
  try {
    res = await fetch(url, { signal: controller.signal });
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      throw new MapboxNetworkError('timeout after 5s');
    }
    throw new MapboxNetworkError(e instanceof Error ? e.message : 'network error');
  } finally {
    clearTimeout(timeout);
  }

  if (res.status === 401) throw new MapboxAuthError('Invalid Mapbox token');
  if (!res.ok) throw new MapboxNetworkError(`HTTP ${res.status}`);

  return (await res.json()) as MapboxResponse;
}

/**
 * Test-only helpers. The real implementation is a no-op; the mock at
 * `__mocks__/mapbox.ts` (aliased in `vitest.config.ts`) overrides these.
 * Exported here so TypeScript resolves test imports of `@/lib/mapbox`.
 */
export function __setMapboxFixture(_query: string, _fixture: unknown): void {
  // no-op stub overridden by __mocks__/mapbox.ts during tests
}
export function __resetMapbox(): void {
  // no-op stub overridden by __mocks__/mapbox.ts during tests
}
