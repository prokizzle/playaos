/**
 * Per-IP throttle on failed API key authentication (ADR-136).
 *
 * Two thresholds per IP per window:
 * - **Any failure** (missing or non-Bearer Authorization header, malformed key,
 *   or a well-formed key that is unknown, revoked or expired): after
 *   `maxFailures`, requests from the IP that carry no well-formed key are
 *   refused with 429 for the rest of the window, before any database lookup.
 *   This sheds unauthenticated path enumeration and garbage credentials.
 * - **Well-formed key failures** only: after `maxKeyFailures`, requests from
 *   the IP that carry a well-formed key this instance has not seen succeed are
 *   refused too. This sheds key guessing.
 *
 * **A well-formed key is not refused by someone else's failures until the
 * second, higher threshold.** Camp websites and other Vercel tenants share
 * egress IPs, and new instances (scale-out during a surge) have not yet seen a
 * camp's key succeed. If another tenant on that IP sends 401s (a stale key
 * during a rotation, a scanner), the camp's valid key is still validated (one
 * indexed lookup) instead of getting 429. Only a flood of well-formed unknown
 * keys from the IP refuses well-formed keys too, and even then a key this
 * instance has already validated (kept as its SHA-256 hash for
 * `knownKeyTtlMs`) skips the throttle and is validated as normal, so
 * revocation still applies.
 *
 * In-memory and per-instance, like `public-rate-limit.ts`: an abuse guard, not
 * a distributed quota. Callers pass an IP bucket key (IPv6 reduced to /64, see
 * lib/client-ip.ts). The maps are bounded; past `maxTrackedIps` the oldest
 * entry is evicted, so an attacker rotating through many networks can evict a
 * throttled entry. That attacker is the edge firewall's job, not this one's.
 */

export interface ApiKeyAuthThrottleOptions {
  /** Failures of any kind allowed per IP per window; then requests without a well-formed key are refused. */
  maxFailures?: number;
  /** Well-formed-key failures allowed per IP per window; then unknown well-formed keys are refused too. */
  maxKeyFailures?: number;
  windowMs?: number;
  maxTrackedIps?: number;
  /** How long a successfully validated key hash skips the throttle. */
  knownKeyTtlMs?: number;
  maxKnownKeys?: number;
}

export interface FailureOutcome {
  /** Failures from this IP in the current window, including this one. */
  failures: number;
  /** Well-formed-key failures from this IP in the current window. */
  keyFailures: number;
  /**
   * Set only on the failure that crossed a threshold: "credentials" when
   * `maxFailures` was reached (requests without a well-formed key are now
   * refused), "keys" when `maxKeyFailures` was reached (unknown well-formed
   * keys are refused too).
   */
  tripped: "credentials" | "keys" | null;
}

export interface RejectOutcome {
  retryAfter: number;
  /** Requests refused from this IP in the current window, including this one. */
  rejected: number;
}

export interface ApiKeyAuthThrottle {
  /**
   * Returns a refusal if `ip` is throttled for this request, else null.
   * `keyHash` is the SHA-256 of a well-formed key, or null when the request
   * carries none (missing, non-Bearer or malformed credential).
   */
  check(ip: string, keyHash: string | null, now: number): RejectOutcome | null;
  /** `wellFormed`: the failed credential was a well-formed key (unknown, revoked or expired). */
  recordFailure(ip: string, now: number, wellFormed: boolean): FailureOutcome;
  rememberValidKey(keyHash: string, now: number): void;
}

interface IpBucket {
  failures: number;
  keyFailures: number;
  rejected: number;
  resetAt: number;
}

export const DEFAULT_MAX_AUTH_FAILURES = 20;
export const DEFAULT_MAX_KEY_FAILURES = 200;
export const DEFAULT_AUTH_FAILURE_WINDOW_MS = 5 * 60_000;
const DEFAULT_MAX_TRACKED_IPS = 10_000;
const DEFAULT_KNOWN_KEY_TTL_MS = 10 * 60_000;
const DEFAULT_MAX_KNOWN_KEYS = 1_000;

export function createApiKeyAuthThrottle(options: ApiKeyAuthThrottleOptions = {}): ApiKeyAuthThrottle {
  const maxFailures = options.maxFailures ?? DEFAULT_MAX_AUTH_FAILURES;
  const maxKeyFailures = options.maxKeyFailures ?? DEFAULT_MAX_KEY_FAILURES;
  const windowMs = options.windowMs ?? DEFAULT_AUTH_FAILURE_WINDOW_MS;
  const maxTrackedIps = options.maxTrackedIps ?? DEFAULT_MAX_TRACKED_IPS;
  const knownKeyTtlMs = options.knownKeyTtlMs ?? DEFAULT_KNOWN_KEY_TTL_MS;
  const maxKnownKeys = options.maxKnownKeys ?? DEFAULT_MAX_KNOWN_KEYS;

  const ips = new Map<string, IpBucket>();
  const knownKeys = new Map<string, number>();

  function liveBucket(ip: string, now: number): IpBucket | undefined {
    const bucket = ips.get(ip);
    if (bucket && now >= bucket.resetAt) {
      ips.delete(ip);
      return undefined;
    }
    return bucket;
  }

  function isKnownKey(keyHash: string | null, now: number): boolean {
    if (keyHash === null) return false;
    const expiresAt = knownKeys.get(keyHash);
    if (expiresAt === undefined) return false;
    if (now >= expiresAt) {
      knownKeys.delete(keyHash);
      return false;
    }
    return true;
  }

  return {
    check(ip, keyHash, now) {
      const bucket = liveBucket(ip, now);
      if (!bucket) return null;
      if (keyHash === null) {
        if (bucket.failures < maxFailures) return null;
      } else if (bucket.keyFailures < maxKeyFailures || isKnownKey(keyHash, now)) {
        return null;
      }
      bucket.rejected += 1;
      return { retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)), rejected: bucket.rejected };
    },

    recordFailure(ip, now, wellFormed) {
      let bucket = liveBucket(ip, now);
      if (!bucket) {
        makeRoom(ips, maxTrackedIps, (b) => now >= b.resetAt);
        bucket = { failures: 0, keyFailures: 0, rejected: 0, resetAt: now + windowMs };
        ips.set(ip, bucket);
      }
      bucket.failures += 1;
      if (wellFormed) bucket.keyFailures += 1;
      let tripped: FailureOutcome["tripped"] = null;
      if (bucket.failures === maxFailures) tripped = "credentials";
      else if (wellFormed && bucket.keyFailures === maxKeyFailures) tripped = "keys";
      return { failures: bucket.failures, keyFailures: bucket.keyFailures, tripped };
    },

    rememberValidKey(keyHash, now) {
      // Re-insert so Map order tracks recency and eviction drops the stalest key.
      knownKeys.delete(keyHash);
      makeRoom(knownKeys, maxKnownKeys, (expiresAt) => now >= expiresAt);
      knownKeys.set(keyHash, now + knownKeyTtlMs);
    },
  };
}

/** Keep `map` below `max` entries: drop expired entries, then the oldest. */
function makeRoom<V>(map: Map<string, V>, max: number, isExpired: (value: V) => boolean): void {
  if (map.size < max) return;
  for (const [key, value] of map) {
    if (isExpired(value)) map.delete(key);
  }
  while (map.size >= max) {
    const oldest = map.keys().next();
    if (oldest.done) return;
    map.delete(oldest.value);
  }
}
