/**
 * Server-side auth helpers for Next.js server components and server actions.
 *
 * These functions replace:
 *   - requireOrgContext()  from @/lib/auth/clerk
 *   - requirePortalAuth() from @/lib/auth/portal
 *   - auth()              from @clerk/nextjs/server
 *
 * They read from Next.js cookies() and headers() — must be called in a
 * server component, server action, or route handler context.
 */

import type { Role } from "@playa-os/shared";

import { AuthError, OrgContextError, ProfileNotFoundError } from "./errors";
import { verifyCognitoToken } from "./jwt";
import { type CookieStore, getSession, refreshSession } from "./session";
import type { AuthContext, PlatformAuth } from "./types";

/**
 * Resolve org and profile context for portal routes.
 *
 * Replaces requireOrgContext() and requirePortalAuth() from the Clerk-based auth.
 *
 * Flow:
 *   1. Read access token from cookies
 *   2. Validate JWT (attempt refresh if expired)
 *   3. Read x-org-host header to resolve org
 *   4. Extract cognitoSub from JWT claims
 *   5. Return AuthContext (orgId, profileId, role, etc. come from JWT custom claims)
 *
 * Note: In the current Clerk implementation, requireOrgContext delegates to requirePortalAuth
 * which does a DB lookup for the profile. In the Cognito implementation, the pre-token-generation
 * Lambda trigger embeds orgId, profileId, and role directly in the JWT claims, eliminating
 * the DB round-trip on every request.
 *
 * When JWT custom claims are not present (e.g. first login before trigger is configured),
 * consuming apps must fall back to DB lookup. The server.ts helpers provide the cognitoSub
 * so the app layer can query `profiles` by `cognitoSub + orgId`.
 *
 * @param deps.cookies - Next.js cookies() store
 * @param deps.headers - Function returning header values (wraps Next.js headers())
 * @param deps.resolveOrg - App-provided function to resolve org from hostname
 * @param deps.resolveProfile - App-provided function to resolve profile from cognitoSub + orgId
 */
export async function requireOrgContext(deps: {
  cookies: CookieStore;
  getHeader: (name: string) => string | null;
  resolveOrg?: (host: string) => Promise<{ id: string } | null>;
  resolveProfile?: (
    cognitoSub: string,
    orgId: string,
  ) => Promise<{
    id: string;
    role: string;
    email: string;
  } | null>;
}): Promise<AuthContext> {
  const { cookies, getHeader, resolveOrg, resolveProfile } = deps;

  // 1. Get and validate session
  let session = await getSession(cookies);

  // 2. Attempt refresh if session is null but refresh token exists
  if (!session) {
    const refreshed = await refreshSession(cookies);
    if (refreshed) {
      session = await getSession(cookies);
    }
  }

  if (!session) {
    throw new AuthError();
  }

  const cognitoSub = session.sub;
  if (!cognitoSub) {
    throw new AuthError("Invalid token: missing sub claim");
  }

  // 3. Resolve org from x-org-host header
  const host = getHeader("x-org-host");
  if (!host) {
    throw new OrgContextError("No organization context — missing x-org-host header");
  }

  // Try JWT custom claims first (set by pre-token-generation Lambda)
  const jwtOrgId = session["custom:orgId"];
  const jwtProfileId = session["custom:profileId"];
  const jwtRole = session["custom:role"];

  // If all claims are present in JWT and orgId matches, skip DB lookup
  if (jwtOrgId && jwtProfileId && jwtRole && session.email) {
    return {
      orgId: jwtOrgId,
      profileId: jwtProfileId,
      userId: jwtProfileId,
      cognitoSub,
      role: jwtRole as Role,
      email: session.email,
    };
  }

  // Fall back to app-provided resolvers (DB lookup)
  if (!resolveOrg) {
    throw new OrgContextError("Cannot resolve org — no resolveOrg function provided and JWT claims are missing");
  }

  const org = await resolveOrg(host);
  if (!org) {
    throw new OrgContextError("Organization not found");
  }

  if (!resolveProfile) {
    throw new ProfileNotFoundError(
      "Cannot resolve profile — no resolveProfile function provided and JWT claims are missing",
    );
  }

  const profile = await resolveProfile(cognitoSub, org.id);
  if (!profile) {
    throw new ProfileNotFoundError();
  }

  return {
    orgId: org.id,
    profileId: profile.id,
    userId: profile.id,
    cognitoSub,
    role: profile.role as Role,
    email: profile.email,
  };
}

/**
 * Portal auth — same as requireOrgContext but with a more descriptive name
 * to match the existing requirePortalAuth() convention.
 *
 * Replaces requirePortalAuth() from @/lib/auth/portal.
 */
export async function requirePortalAuth(deps: Parameters<typeof requireOrgContext>[0]): Promise<AuthContext> {
  return requireOrgContext(deps);
}

/**
 * Lightweight platform auth — returns userId/cognitoSub or null.
 * Does not require org context. Used by platform routes.
 *
 * Replaces auth() from @clerk/nextjs/server.
 */
export async function auth(cookies: CookieStore): Promise<PlatformAuth> {
  const session = await getSession(cookies);

  if (!session) {
    return { userId: null, cognitoSub: null, email: null };
  }

  return {
    userId: session.sub,
    cognitoSub: session.sub,
    email: session.email ?? null,
  };
}

/**
 * Validate a Bearer token from an Authorization header.
 * Used by API routes that receive tokens from client-side requests.
 *
 * Replaces getAuthenticatedUser() from @/lib/api/auth.
 */
export async function validateBearerToken(authorizationHeader: string | null): Promise<{
  cognitoSub: string;
  email: string;
  claims: Record<string, unknown>;
} | null> {
  if (!authorizationHeader) return null;

  const token = authorizationHeader.replace(/^Bearer\s+/i, "");
  if (!token) return null;

  try {
    const payload = await verifyCognitoToken(token);
    return {
      cognitoSub: payload.sub,
      email: payload.email ?? "",
      claims: payload as unknown as Record<string, unknown>,
    };
  } catch (_error) {
    return null;
  }
}
