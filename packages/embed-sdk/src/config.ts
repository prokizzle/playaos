/**
 * Public API endpoint for fetching org configuration by camp key.
 * Custom elements call this on mount to discover their org context.
 */
/** Shared base for all embed v1 API endpoints (config, dues/me, …). Single source of truth. */
export const EMBED_API_BASE = "https://api.playaos.app/api/embed/v1";

const CONFIG_ENDPOINT = `${EMBED_API_BASE}/config`;

export interface DuesWidget {
  tierKey: string;
  widgetId: string;
  label: string | null;
}

export interface OrgConfig {
  org: { name: string; slug: string };
  stripe: { publishableKey: string | null };
  theme: { primaryColor: string | null; fontFamily: string | null };
  features: Record<string, boolean>;
  /** Active Givebutter dues widgets per tier (empty if dues off / none configured). */
  dues?: { accountId?: string | null; widgets: DuesWidget[] };
}

const configCache = new Map<string, { config: OrgConfig; expiresAt: number }>();
const CACHE_TTL = 60_000; // 60s (matches CDN cache)
const pendingRequests = new Map<string, Promise<OrgConfig>>();

/**
 * Fetch org config for a camp key. Results are cached for 60s and
 * concurrent requests for the same key are deduplicated.
 */
export async function fetchConfig(campKey: string): Promise<OrgConfig> {
  // Check cache
  const cached = configCache.get(campKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.config;
  }

  // Deduplicate concurrent requests
  const pending = pendingRequests.get(campKey);
  if (pending) return pending;

  const request = _doFetch(campKey);
  pendingRequests.set(campKey, request);

  try {
    const config = await request;
    return config;
  } finally {
    pendingRequests.delete(campKey);
  }
}

async function _doFetch(campKey: string): Promise<OrgConfig> {
  const url = `${CONFIG_ENDPOINT}?camp_key=${encodeURIComponent(campKey)}`;
  const res = await fetch(url);

  if (!res.ok) {
    throw new Error(`Config fetch failed: ${res.status}`);
  }

  const config: OrgConfig = await res.json();

  configCache.set(campKey, {
    config,
    expiresAt: Date.now() + CACHE_TTL,
  });

  return config;
}

/** Clear config cache (useful in tests) */
export function clearConfigCache(): void {
  configCache.clear();
}
