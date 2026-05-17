const TTL_MS = 5 * 60 * 1000;
const NEGATIVE_TTL_MS = 30 * 1000;
const FETCH_TIMEOUT_MS = 5000;

let cache: { jwks: { keys: object[] }; expiresAt: number } | null = null;
let negativeCachedUntil = 0;
let inFlight: Promise<{ keys: object[] }> | null = null;

function jwksUrl(): string {
  return `${process.env.AUTH_JWT_ISSUER ?? "https://auth.playaos.app"}/.well-known/jwks.json`;
}

export async function fetchJwks(): Promise<{ keys: object[] }> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) return cache.jwks;

  // Negative cache — under a sustained JWKS outage, every verifier call would
  // otherwise re-trigger a fetch and pile up against the unreachable endpoint.
  if (negativeCachedUntil > now) {
    if (cache) return cache.jwks; // stale-while-error: prefer last-known-good if we have it
    throw new Error("JWKS fetch in cooldown after recent failure");
  }

  // Serialize concurrent callers — multiple verifier calls during a cold
  // start would otherwise each fire their own request.
  if (inFlight) return inFlight;

  const p = (async () => {
    try {
      const res = await fetch(jwksUrl(), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
      const jwks = (await res.json()) as { keys: object[] };
      cache = { jwks, expiresAt: Date.now() + TTL_MS };
      negativeCachedUntil = 0;
      return jwks;
    } catch (err) {
      negativeCachedUntil = Date.now() + NEGATIVE_TTL_MS;
      // Stale-while-error: serve the last-known-good keys if we have any.
      // Without this, the first refresh failure after a cache miss throws
      // even though we hold valid keys from a prior fetch.
      if (cache) return cache.jwks;
      throw err;
    } finally {
      inFlight = null;
    }
  })();
  inFlight = p;
  return p;
}

export function _clearJwksCacheForTests(): void {
  cache = null;
  inFlight = null;
  negativeCachedUntil = 0;
}
