export type ScopeName = "embed";

export interface TokenClaims {
  sub: string;
  org: string;
  role: "applicant" | "member" | "admin" | "super_admin";
  scope: ScopeName;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

// Discriminated union enforces that every caller is EITHER asserting an expected
// audience (the safe default) OR explicitly opting into the audience-check bypass
// (allowed only for /userinfo — the bypass is grep-auditable via the literal
// `_unsafe_skip_audience_check` token).
export type VerifyOptions =
  | { expectedAud: string; _unsafe_skip_audience_check?: never }
  | { expectedAud?: never; _unsafe_skip_audience_check: true };

export type VerifyResult =
  | { ok: true; claims: TokenClaims }
  | {
      ok: false;
      reason: "invalid_signature" | "expired" | "wrong_aud" | "wrong_iss" | "malformed" | "ttl_exceeds_max";
    };

// Maximum lifetime of a PlayaOS-issued token, in seconds. The issuer
// (apps/auth) and verifier (this package) both reference this constant —
// the verifier rejects tokens whose `exp - iat` exceeds it (J7
// defense-in-depth from the PLA-490 threat model).
export const MAX_TTL_SECONDS = 900;
