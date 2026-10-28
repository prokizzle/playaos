import type { Href } from 'expo-router';

function stableSerialize(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${stableSerialize(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(String(value));
}

/** Stable React `key` for expo-router `Href` values (string or object). */
export function hrefKey(route: Href): string {
  if (typeof route === 'string') {
    return route;
  }
  if (route && typeof route === 'object' && 'pathname' in route) {
    const { pathname, params } = route as { pathname?: string; params?: unknown };
    if (typeof pathname === 'string' && pathname.length > 0) {
      return params === undefined ? pathname : `${pathname}?${stableSerialize(params)}`;
    }
  }
  return stableSerialize(route);
}
