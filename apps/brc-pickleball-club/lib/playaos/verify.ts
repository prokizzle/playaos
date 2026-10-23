// The API verifies the access token and resolves the camp profile (ADR-086/121).
// A token's auth subject is not a profile ID; never decode it for authorization.
import { playaos } from "./client";

/** A failed membership lookup is not evidence that a saved session is invalid. */
export class IdentityUnavailableError extends Error {
  readonly status = 503;
  readonly retryAfter = 5;

  constructor(cause: unknown) {
    super("Camp identity is temporarily unavailable. Please retry.", { cause });
    this.name = "IdentityUnavailableError";
  }
}

export function isIdentityUnavailable(error: unknown): error is IdentityUnavailableError {
  return error instanceof IdentityUnavailableError;
}

export type SessionRole = "member" | "admin" | "applicant" | "super_admin";
export interface SessionClaims {
  profileId: string;
  email?: string;
  name?: string;
  role: SessionRole;
  orgId: string;
}

function requireOrgId(): string {
  const id = process.env.PLAYAOS_ORG_ID;
  if (!id) throw new Error("PLAYAOS_ORG_ID env not set");
  return id;
}

export async function resolveMemberClaims(accessToken: string): Promise<SessionClaims> {
  const orgId = requireOrgId();
  const member = await playaos.withMember(accessToken).members
    .get("me", { signal: AbortSignal.timeout(10000) })
    .catch((error: unknown) => {
      const status = typeof error === "object" && error !== null && "status" in error ? error.status : undefined;
      if (status === 401 || status === 403 || status === 404) throw error;
      throw new IdentityUnavailableError(error);
    });
  if (member.orgId !== orgId) throw new Error("Identity belongs to another camp");
  if (!["member", "admin", "applicant", "super_admin"].includes(member.role ?? "")) {
    throw new Error("Identity has an unknown role");
  }
  if (!member.id) throw new Error("Identity has no profile ID");
  return {
    profileId: member.id,
    orgId,
    role: member.role as SessionRole,
    email: member.email,
    name: member.name ?? undefined,
  };
}

export function isBrcAdmin(claims: SessionClaims): boolean {
  return claims.orgId === requireOrgId() && (claims.role === "admin" || claims.role === "super_admin");
}

export function isBrcMember(claims: SessionClaims): boolean {
  return claims.orgId === requireOrgId() && ["member", "admin", "super_admin"].includes(claims.role);
}
