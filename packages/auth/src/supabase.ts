import { importJWK, errors as joseErrors, jwtVerify } from "jose";

const SUPABASE_ALLOWED_ALGS = ["ES256", "RS256", "EdDSA"] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROFILE_ROLES = new Set(["applicant", "member", "admin", "super_admin"]);
const JWKS_TTL_MS = 5 * 60 * 1000;
const JWKS_NEGATIVE_TTL_MS = 30 * 1000;
const JWKS_TIMEOUT_MS = 5_000;

const jwksCache = new Map<
  string,
  {
    keys: object[];
    expiresAt: number;
    negativeCachedUntil: number;
    inFlight: Promise<{ keys: object[] }> | null;
  }
>();

class SupabaseJwksError extends Error {}

export interface SupabaseAuthConfig {
  supabaseUrl: string;
  expectedAud?: string;
}

export interface SupabaseJwtClaims {
  sub: string;
  aud: string | string[];
  iss: string;
  exp: number;
  iat: number;
  role: string;
  email?: string;
  org_id?: string;
  profile_id?: string;
  profile_role?: "applicant" | "member" | "admin" | "super_admin";
  client_id?: string;
}

export interface SupabaseOrgContextClaims {
  supabaseUserId: string;
  orgId: string;
  profileId: string;
  role: "applicant" | "member" | "admin" | "super_admin";
  email: string | null;
  clientId: string | null;
}

export type SupabaseVerifyResult =
  | { ok: true; claims: SupabaseJwtClaims }
  | {
      ok: false;
      reason:
        | "missing_config"
        | "invalid_signature"
        | "expired"
        | "wrong_aud"
        | "wrong_iss"
        | "malformed"
        | "jwks_unavailable";
    };

export type SupabaseOrgContextResult =
  | { ok: true; context: SupabaseOrgContextClaims }
  | { ok: false; reason: "missing_org_claims" | "malformed" };

function normalizeSupabaseUrl(raw: string): string {
  return raw.replace(/\/+$/, "");
}

function getConfig(input?: Partial<SupabaseAuthConfig>): SupabaseAuthConfig | null {
  const supabaseUrl = input?.supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  if (!supabaseUrl) return null;
  return {
    supabaseUrl: normalizeSupabaseUrl(supabaseUrl),
    expectedAud: input?.expectedAud?.trim() || "authenticated",
  };
}

function issuerFor(supabaseUrl: string): string {
  return `${supabaseUrl}/auth/v1`;
}

function decodeJwtPayload(token: string): unknown {
  const [, payload] = token.split(".");
  if (!payload) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

async function fetchSupabaseJwks(
  supabaseUrl: string,
  options: { forceRefresh?: boolean } = {},
): Promise<{ keys: object[] }> {
  const issuer = issuerFor(supabaseUrl);
  const now = Date.now();
  const cached = jwksCache.get(issuer);
  if (!options.forceRefresh && cached && cached.expiresAt > now) return { keys: cached.keys };
  if (cached?.negativeCachedUntil && cached.negativeCachedUntil > now) {
    if (cached.keys.length > 0) return { keys: cached.keys };
    throw new SupabaseJwksError("Supabase JWKS fetch in cooldown after recent failure");
  }
  if (cached?.inFlight) return cached.inFlight;

  let inFlight!: Promise<{ keys: object[] }>;
  inFlight = (async () => {
    try {
      const response = await fetch(`${issuer}/.well-known/jwks.json`, {
        signal: AbortSignal.timeout(JWKS_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new SupabaseJwksError(`Supabase JWKS fetch failed: ${response.status}`);
      }

      const jwks = (await response.json()) as { keys?: object[] };
      if (!Array.isArray(jwks.keys)) {
        throw new SupabaseJwksError("Supabase JWKS response did not include keys");
      }

      jwksCache.set(issuer, {
        keys: jwks.keys,
        expiresAt: Date.now() + JWKS_TTL_MS,
        negativeCachedUntil: 0,
        inFlight: null,
      });
      return { keys: jwks.keys };
    } catch (err) {
      const current = jwksCache.get(issuer);
      if (current) {
        jwksCache.set(issuer, {
          ...current,
          negativeCachedUntil: Date.now() + JWKS_NEGATIVE_TTL_MS,
          inFlight: null,
        });
        if (current.keys.length > 0) return { keys: current.keys };
      }
      if (err instanceof SupabaseJwksError) throw err;
      throw new SupabaseJwksError("Supabase JWKS fetch failed", { cause: err });
    } finally {
      const current = jwksCache.get(issuer);
      if (current?.inFlight === inFlight) {
        jwksCache.set(issuer, { ...current, inFlight: null });
      }
    }
  })();

  jwksCache.set(issuer, {
    keys: cached?.keys ?? [],
    expiresAt: cached?.expiresAt ?? 0,
    negativeCachedUntil: cached?.negativeCachedUntil ?? 0,
    inFlight,
  });
  return inFlight;
}

export function extractBearerToken(header: string | null | undefined): string | null {
  const token = header?.match(/^Bearer\s+(.+)$/i)?.[1].trim();
  return token && token.length > 0 ? token : null;
}

export function looksLikeSupabaseJwt(jwt: string, input?: Partial<SupabaseAuthConfig>): boolean {
  const config = getConfig(input);
  if (!config) return false;
  const payload = decodeJwtPayload(jwt);
  return (
    typeof payload === "object" &&
    payload !== null &&
    "iss" in payload &&
    (payload as { iss?: unknown }).iss === issuerFor(config.supabaseUrl)
  );
}

export async function verifySupabaseJwt(
  jwt: string,
  input?: Partial<SupabaseAuthConfig>,
): Promise<SupabaseVerifyResult> {
  const config = getConfig(input);
  if (!config) return { ok: false, reason: "missing_config" };

  try {
    let { keys } = await fetchSupabaseJwks(config.supabaseUrl);
    const getKey = async (header: { kid?: string; alg?: string }) => {
      if (!header.alg || !SUPABASE_ALLOWED_ALGS.includes(header.alg as (typeof SUPABASE_ALLOWED_ALGS)[number])) {
        throw new joseErrors.JOSEAlgNotAllowed("algorithm not allowed");
      }
      let jwk = keys.find((key) => (key as { kid?: string }).kid === header.kid);
      if (!jwk) {
        keys = (await fetchSupabaseJwks(config.supabaseUrl, { forceRefresh: true })).keys;
        jwk = keys.find((key) => (key as { kid?: string }).kid === header.kid);
      }
      if (!jwk) throw new joseErrors.JWKSNoMatchingKey("kid not found");
      return importJWK(jwk as Parameters<typeof importJWK>[0], header.alg);
    };

    const verifyOptions: Parameters<typeof jwtVerify>[2] = {
      algorithms: [...SUPABASE_ALLOWED_ALGS],
      issuer: issuerFor(config.supabaseUrl),
      clockTolerance: 30,
    };
    if (config.expectedAud) {
      verifyOptions.audience = config.expectedAud;
    }

    const { payload } = await jwtVerify(jwt, getKey, verifyOptions);
    if (typeof payload.sub !== "string" || typeof payload.iat !== "number" || typeof payload.exp !== "number") {
      return { ok: false, reason: "malformed" };
    }
    if (typeof payload.role !== "string") {
      return { ok: false, reason: "malformed" };
    }

    return { ok: true, claims: payload as unknown as SupabaseJwtClaims };
  } catch (err) {
    if (err instanceof SupabaseJwksError) return { ok: false, reason: "jwks_unavailable" };
    if (err instanceof joseErrors.JWTExpired) return { ok: false, reason: "expired" };
    if (err instanceof joseErrors.JWTClaimValidationFailed) {
      if (err.claim === "aud") return { ok: false, reason: "wrong_aud" };
      if (err.claim === "iss") return { ok: false, reason: "wrong_iss" };
      return { ok: false, reason: "malformed" };
    }
    if (err instanceof joseErrors.JOSEAlgNotAllowed) return { ok: false, reason: "invalid_signature" };
    if (err instanceof joseErrors.JWSSignatureVerificationFailed) return { ok: false, reason: "invalid_signature" };
    return { ok: false, reason: "invalid_signature" };
  }
}

export function supabaseClaimsToOrgContext(claims: SupabaseJwtClaims): SupabaseOrgContextResult {
  if (!UUID_RE.test(claims.sub)) return { ok: false, reason: "malformed" };
  if (!claims.org_id || !claims.profile_id || !claims.profile_role) {
    return { ok: false, reason: "missing_org_claims" };
  }
  if (!UUID_RE.test(claims.org_id) || !UUID_RE.test(claims.profile_id)) {
    return { ok: false, reason: "malformed" };
  }
  if (!PROFILE_ROLES.has(claims.profile_role)) {
    return { ok: false, reason: "malformed" };
  }

  return {
    ok: true,
    context: {
      supabaseUserId: claims.sub,
      orgId: claims.org_id,
      profileId: claims.profile_id,
      role: claims.profile_role,
      email: typeof claims.email === "string" ? claims.email : null,
      clientId: typeof claims.client_id === "string" ? claims.client_id : null,
    },
  };
}

export function _clearSupabaseJwksCacheForTests(): void {
  jwksCache.clear();
}
