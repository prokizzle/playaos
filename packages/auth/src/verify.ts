import { importJWK, errors as joseErrors, jwtVerify } from "jose";

import { fetchJwks } from "./jwks-client";
import type { TokenClaims, VerifyOptions, VerifyResult } from "./types";
import { MAX_TTL_SECONDS } from "./types";

const ALLOWED_ALGS = ["ES256"] as const;

function expectedIssuer(): string {
  return process.env.AUTH_JWT_ISSUER ?? "https://auth.playaos.app";
}

// Defense-in-depth (J7 from PLA-490 threat model): the verifier independently
// rejects tokens whose `exp - iat` exceeds MAX_TTL_SECONDS. Single-sourced
// from types.ts so the issuer (apps/auth/src/lib/jwt.ts) and verifier stay in
// lockstep.

export async function verifyPlayaOSToken(jwt: string, opts: VerifyOptions): Promise<VerifyResult> {
  try {
    const { keys } = await fetchJwks();
    const getKey = async (header: { kid?: string; alg?: string }) => {
      if (!header.alg || !ALLOWED_ALGS.includes(header.alg as (typeof ALLOWED_ALGS)[number])) {
        throw new joseErrors.JOSEAlgNotAllowed("algorithm not allowed");
      }
      const jwk = keys.find((k) => (k as { kid: string }).kid === header.kid);
      if (!jwk) throw new joseErrors.JWKSNoMatchingKey("kid not found");
      return importJWK(jwk as Parameters<typeof importJWK>[0], "ES256");
    };

    const verifyOpts: Parameters<typeof jwtVerify>[2] = {
      algorithms: [...ALLOWED_ALGS],
      issuer: expectedIssuer(),
      clockTolerance: 30,
    };
    // Runtime XOR guard: the discriminated union prevents `{}` or
    // `{ expectedAud, _unsafe_skip_audience_check: true }` at compile time,
    // but a JS-only caller can still pass either. Fail closed.
    const hasAud = "expectedAud" in opts && opts.expectedAud !== undefined;
    const hasBypass = "_unsafe_skip_audience_check" in opts && opts._unsafe_skip_audience_check === true;
    if (hasAud === hasBypass) {
      return { ok: false, reason: "malformed" };
    }
    if (hasAud) {
      verifyOpts.audience = opts.expectedAud;
    }
    // else: skip aud check; jose will still enforce sig/iss/exp.

    const { payload } = await jwtVerify(jwt, getKey, verifyOpts);

    // Fail closed if either timestamp is missing — jose's jwtVerify enforces
    // `exp` when present but does not require it. We do.
    if (typeof payload.iat !== "number" || typeof payload.exp !== "number") {
      return { ok: false, reason: "malformed" };
    }
    if (payload.exp - payload.iat > MAX_TTL_SECONDS) {
      return { ok: false, reason: "ttl_exceeds_max" };
    }

    return { ok: true, claims: payload as unknown as TokenClaims };
  } catch (err) {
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
