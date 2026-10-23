// lib/playaos/verify.ts
// Edge-runtime-compatible JWT verify against the PlayaOS IdP's JWKS.
// Used by middleware.ts (edge) and the /api/auth/session route handler (node).

import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";

const AUTH_BASE =
  process.env.NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL ?? "https://auth.playaos.app";

// jose's createRemoteJWKSet caches keys per kid and refetches on miss/TTL.
// Single instance per server runtime is correct (don't recreate per request).
const JWKS = createRemoteJWKSet(new URL("/.well-known/jwks.json", AUTH_BASE));

// The PlayaOS IdP (apps/auth/src/lib/jwt.ts: .setAudience(p.orgId)) puts the
// org UUID in the `aud` claim — NOT the OAuth client_id. Verify against that
// so a token issued for another camp's org can't ride into BRC admin.
// Fail closed if PLAYAOS_ORG_ID is unset — silently skipping the aud check
// would let any IdP-signed token through.
function requireOrgId(): string {
  const id = process.env.PLAYAOS_ORG_ID;
  if (!id) {
    throw new Error(
      "PLAYAOS_ORG_ID env not set — required for ID-token audience verification (fail-closed)",
    );
  }
  return id;
}

export type SessionRole = "member" | "admin" | "applicant" | "super_admin";

export type SessionClaims = {
  sub: string;
  email?: string;
  name?: string;
  role: SessionRole;
  orgId: string;
};

export async function verifyIdToken(idToken: string): Promise<SessionClaims> {
  const { payload }: { payload: JWTPayload } = await jwtVerify(idToken, JWKS, {
    issuer: AUTH_BASE,
    audience: requireOrgId(),
    algorithms: ["ES256"],
    clockTolerance: 30,
  });

  const role = payload.role as SessionRole | undefined;
  // IdP signs the org UUID under `org` (apps/auth/src/lib/jwt.ts:27 — `org: p.orgId`);
  // accept `orgId` too for any legacy / future variants. Reject non-string values
  // so the cast to SessionClaims.orgId stays honest.
  const rawOrg = payload.org ?? payload.orgId;
  const orgId = typeof rawOrg === "string" ? rawOrg : undefined;
  if (!role) throw new Error("verify: token missing 'role' claim");
  if (!orgId) throw new Error("verify: token missing 'org' (or 'orgId') claim");
  if (!payload.sub) throw new Error("verify: token missing 'sub' claim");

  return {
    sub: String(payload.sub),
    email: typeof payload.email === "string" ? payload.email : undefined,
    name: typeof payload.name === "string" ? payload.name : undefined,
    role,
    orgId,
  };
}

export function isBrcAdmin(claims: SessionClaims): boolean {
  const brcOrgId = process.env.PLAYAOS_ORG_ID;
  if (!brcOrgId) {
    throw new Error("isBrcAdmin: PLAYAOS_ORG_ID env not set");
  }
  return (
    claims.orgId === brcOrgId &&
    (claims.role === "admin" || claims.role === "super_admin")
  );
}

// Member-tier access: any role in the BRC org that's at least a member.
// Admins/super_admins are members too (they can see /member as well as /admin).
// `applicant` is intentionally excluded — a mid-onboarding applicant hits the
// 403 rather than the member portal (no "application pending" surface yet).
// Fail closed if PLAYAOS_ORG_ID is unset — mirrors isBrcAdmin so a missing env
// can't silently widen access across orgs.
export function isBrcMember(claims: SessionClaims): boolean {
  const brcOrgId = process.env.PLAYAOS_ORG_ID;
  if (!brcOrgId) {
    throw new Error("isBrcMember: PLAYAOS_ORG_ID env not set");
  }
  return (
    claims.orgId === brcOrgId &&
    (claims.role === "member" ||
      claims.role === "admin" ||
      claims.role === "super_admin")
  );
}
