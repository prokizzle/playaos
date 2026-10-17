import type { AppleJwtPayload, JwksKey } from "./types.ts";

export const APPLE_JWKS_URL = "https://appleid.apple.com/auth/keys";
export const APPLE_ISSUER = "https://appleid.apple.com";

const JWKS_TTL_MS = 60 * 60 * 1000;
const JWKS_FETCH_TIMEOUT_MS = 5_000;
/** Cap forced JWKS refreshes so a public flood of unknown kids cannot 1:1 hit Apple. */
const JWKS_FORCE_REFRESH_COOLDOWN_MS = 60_000;
/** Clock skew tolerance for Apple notification `exp` / future `iat` checks. */
export const APPLE_JWT_CLOCK_TOLERANCE_SECONDS = 60;
/** Reject tokens whose `iat` is more than this far in the future (beyond clock skew). */
const MAX_FUTURE_IAT_SECONDS = 60;
/**
 * Apple's docs samples often omit `exp`. When absent, reject notifications whose
 * `iat` is older than this window so a captured JWT cannot be replayed forever.
 */
export const APPLE_JWT_MAX_IAT_AGE_SECONDS = 24 * 60 * 60;

interface CachedJwks {
  keys: JwksKey[];
  fetchedAt: number;
}

let jwksCache: CachedJwks | null = null;
let jwksInFlight: Promise<JwksKey[]> | null = null;
let lastForceRefreshAt = 0;

/** Base64URL decode to bytes. */
export function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Reset the module JWKS cache (tests only). */
export function clearAppleJwksCache(): void {
  jwksCache = null;
  jwksInFlight = null;
  lastForceRefreshAt = 0;
}

/** Fetch Apple's public JWKS keys with a short TTL cache and in-flight dedupe. */
export async function fetchApplePublicKeys(
  fetchImpl: typeof fetch = fetch,
  options: { forceRefresh?: boolean } = {},
): Promise<JwksKey[]> {
  const now = Date.now();
  if (!options.forceRefresh && jwksCache && now - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }

  // Join an in-flight fetch even on forceRefresh: a second concurrent Apple
  // request does not help key rotation and amplifies load on a public endpoint.
  // Stamp the cooldown when forceRefresh is requested so joining in-flight still
  // counts as a force attempt.
  if (options.forceRefresh) {
    if (now - lastForceRefreshAt < JWKS_FORCE_REFRESH_COOLDOWN_MS && jwksCache) {
      return jwksCache.keys;
    }
    lastForceRefreshAt = now;
  }
  if (jwksInFlight) return jwksInFlight;

  jwksInFlight = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), JWKS_FETCH_TIMEOUT_MS);
    try {
      const response = await fetchImpl(APPLE_JWKS_URL, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`Failed to fetch Apple JWKS: ${response.status}`);
      }
      const jwks = (await response.json()) as { keys?: JwksKey[] };
      if (!Array.isArray(jwks.keys)) {
        throw new Error("Apple JWKS response missing keys");
      }
      jwksCache = { keys: jwks.keys, fetchedAt: Date.now() };
      return jwks.keys;
    } finally {
      clearTimeout(timeout);
      jwksInFlight = null;
    }
  })();

  return jwksInFlight;
}

async function importRsaKey(key: JwksKey, subtle: SubtleCrypto = crypto.subtle): Promise<CryptoKey> {
  return subtle.importKey(
    "jwk",
    { kty: key.kty, n: key.n, e: key.e, alg: key.alg, ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
}

export interface VerifyAppleJwtOptions {
  expectedAud: string;
  fetchKeys?: () => Promise<JwksKey[]>;
  subtle?: SubtleCrypto;
  /** Override "now" for temporal claim checks (tests). Seconds since epoch. */
  nowSeconds?: number;
}

function assertTemporalClaims(payload: AppleJwtPayload, nowSeconds: number): void {
  if (typeof payload.iat !== "number" || !Number.isFinite(payload.iat)) {
    throw new Error("JWT missing iat claim");
  }
  if (payload.iat - nowSeconds > MAX_FUTURE_IAT_SECONDS) {
    throw new Error("JWT iat is implausibly in the future");
  }
  if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) {
    if (payload.exp + APPLE_JWT_CLOCK_TOLERANCE_SECONDS < nowSeconds) {
      throw new Error("JWT expired");
    }
    return;
  }
  // No exp (common in Apple's published samples): bound replay via iat age.
  if (nowSeconds - payload.iat > APPLE_JWT_MAX_IAT_AGE_SECONDS) {
    throw new Error("JWT iat is too old");
  }
}

/**
 * Verify Apple's signed JWT (iss + aud + signature + temporal claims) and return the payload.
 * Does not parse the nested `events` claim — callers do that separately.
 */
export async function verifyAppleJwt(token: string, options: VerifyAppleJwtOptions): Promise<AppleJwtPayload> {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid JWT format");
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64))) as { kid?: string };
  if (!header.kid) {
    throw new Error("JWT header missing kid");
  }

  const keys = await (options.fetchKeys ?? (() => fetchApplePublicKeys()))();
  let matchingKey = keys.find((k) => k.kid === header.kid);
  if (!matchingKey && !options.fetchKeys) {
    // Apple may have rotated keys — force-refresh once (cooldown-gated) before failing.
    const refreshed = await fetchApplePublicKeys(fetch, { forceRefresh: true });
    matchingKey = refreshed.find((k) => k.kid === header.kid);
  }
  if (!matchingKey) {
    throw new Error(`No matching Apple public key for kid: ${header.kid}`);
  }

  const subtle = options.subtle ?? crypto.subtle;
  const cryptoKey = await importRsaKey(matchingKey, subtle);
  const data = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlDecode(signatureB64);

  const isValid = await subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, signature, data);
  if (!isValid) {
    throw new Error("Invalid JWT signature");
  }

  const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64))) as AppleJwtPayload;

  if (payload.iss !== APPLE_ISSUER) {
    throw new Error(`Invalid issuer: ${payload.iss}`);
  }
  if (payload.aud !== options.expectedAud) {
    throw new Error("Invalid audience");
  }

  assertTemporalClaims(payload, options.nowSeconds ?? Math.floor(Date.now() / 1000));

  return payload;
}
