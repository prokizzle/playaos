/**
 * Deterministic test mock for `@/lib/mapbox`.
 *
 * Wired in `vitest.config.ts` via the `@/lib/mapbox` alias. Tests set query →
 * response fixtures with `__setMapboxFixture`, then `geocodePlaces` returns
 * the fixture (or empty features if no fixture). Use `__status: 401` to
 * simulate auth failure or `__status: 5xx` for network failure.
 */

import type { MapboxFeature, MapboxResponse } from '@/lib/mapbox';

interface FixtureValue {
  features?: MapboxFeature[];
  __status?: number;
}

const fixtures = new Map<string, FixtureValue>();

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

export async function geocodePlaces(query: string): Promise<MapboxResponse> {
  const fixture = fixtures.get(query.toLowerCase());
  if (!fixture) return { features: [] };
  if (fixture.__status === 401) throw new MapboxAuthError('Invalid Mapbox token');
  if (fixture.__status && fixture.__status >= 500) {
    throw new MapboxNetworkError(`HTTP ${fixture.__status}`);
  }
  return { features: fixture.features ?? [] };
}

export function __setMapboxFixture(query: string, fixture: FixtureValue): void {
  fixtures.set(query.toLowerCase(), fixture);
}

export function __resetMapbox(): void {
  fixtures.clear();
}

export type { MapboxFeature, MapboxResponse } from '@/lib/mapbox';
