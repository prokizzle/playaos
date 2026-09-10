import { supabaseClaimsToOrgContext, verifySupabaseJwt } from "@playa-os/auth";
import type { Role } from "@playa-os/shared/types";
import type { Context, MiddlewareHandler } from "hono";

import { UnauthenticatedError } from "../lib/errors";

export interface AuthUser {
  sub: string;
  email: string;
  orgId: string | null;
  role: Role | null;
  profileId: string | null;
}

/**
 * Auth middleware for Hono REST routes.
 *
 * Validates Supabase Bearer token from Authorization header.
 * Extracts user info from Supabase custom org claims.
 *
 * NOT WIRED ANYWHERE, and not usable for browser sessions: it requires the
 * `org_id` / `profile_id` / `profile_role` claims that the custom access-token
 * hook only injects for OAuth-client tokens. A plain login-session JWT is
 * rejected with `missing_org_claims`. For the "org key + acting member" path
 * see `member-auth.ts` (PLA-1193), which takes the org from the API key and
 * resolves the profile by (orgId, sub) instead of reading it off the token.
 */
export function authMiddleware(): MiddlewareHandler {
  return async (c: Context, next) => {
    const authHeader = c.req.header("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      throw new UnauthenticatedError("Missing or invalid Authorization header");
    }

    const token = authHeader.slice(7);
    const user = await validateToken(token);
    c.set("user", user);

    await next();
  };
}

export async function validateToken(token: string): Promise<AuthUser> {
  const result = await verifySupabaseJwt(token);
  if (!result.ok) {
    if (result.reason === "missing_config" && process.env.NODE_ENV !== "production") {
      // Dev fallback: decode without verification when local Supabase config is absent.
      return decodeWithoutVerification(token);
    }
    throw new UnauthenticatedError(`Token validation failed: ${result.reason}`);
  }

  const orgContext = supabaseClaimsToOrgContext(result.claims);
  if (!orgContext.ok) {
    throw new UnauthenticatedError(`Token validation failed: ${orgContext.reason}`);
  }

  return {
    sub: orgContext.context.supabaseUserId,
    email: orgContext.context.email ?? result.claims.email ?? "",
    orgId: orgContext.context.orgId,
    role: orgContext.context.role,
    profileId: orgContext.context.profileId,
  };
}

function decodeWithoutVerification(token: string): AuthUser {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) throw new Error("Invalid JWT format");
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    return {
      sub: payload.sub ?? "dev-user",
      email: payload.email ?? "dev@example.com",
      orgId: payload.org_id ?? null,
      role: (payload.profile_role ?? payload.role) as Role | null,
      profileId: payload.profile_id ?? null,
    };
  } catch {
    throw new UnauthenticatedError("Invalid token: failed to decode JWT");
  }
}

export function getUser(c: Context): AuthUser {
  const user = c.get("user") as AuthUser | undefined;
  if (!user) throw new UnauthenticatedError("No authenticated user in context");
  return user;
}
