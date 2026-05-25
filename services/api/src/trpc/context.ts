import type { FetchCreateContextFnOptions } from "@trpc/server/adapters/fetch";
import type { Context } from "hono";

import { db } from "../lib/db.js";
import { type AuthUser, validateToken } from "../middleware/auth.js";

/** User info extracted from JWT for tRPC context. Derives from AuthUser minus orgId. */
export type ContextUser = Omit<AuthUser, "orgId">;

/** The tRPC context available to all procedures */
export interface TRPCContext {
  db: typeof db;
  user: ContextUser | null;
  orgId: string | null;
  profileId: string | null;
}

// Re-exported so callers can type-annotate procedure inputs without importing from @playa-os/db directly.
export type { DbSchema } from "../lib/db.js";

/**
 * Creates the tRPC context for each request.
 *
 * Compatible with @hono/trpc-server adapter which expects
 * Record<string, unknown> return type and spreads it into
 * the tRPC context.
 *
 * Extracts auth token from Authorization header, validates JWT
 * against Supabase Auth JWKS (or decodes without verification in dev),
 * resolves org from header or JWT claim, and returns context
 * with db, user, orgId, and profileId.
 */
export async function createContext(_opts: FetchCreateContextFnOptions, c: Context): Promise<Record<string, unknown>> {
  const authHeader = c.req.header("Authorization");

  if (!authHeader?.startsWith("Bearer ")) {
    return { db, user: null, orgId: null, profileId: null } as unknown as Record<string, unknown>;
  }

  const token = authHeader.slice(7);

  try {
    const authUser: AuthUser = await validateToken(token);

    const user: ContextUser = {
      sub: authUser.sub,
      email: authUser.email,
      role: authUser.role,
      profileId: authUser.profileId,
    };

    // Org from x-org-host header or JWT claim
    const orgHost = c.req.header("x-org-host");
    const orgId = authUser.orgId;

    if (orgHost) {
      // Resolve org from hostname — in production this will be a DB lookup.
      // For now, use the JWT claim as the source of truth.
      // Full resolution will be wired when domain routers are added.
      const slug = orgHost.split(".")[0];
      if (slug) {
        // TODO: DB lookup by slug to get orgId (will be wired in domain router phase)
        // For now, prefer JWT claim
      }
    }

    return { db, user, orgId, profileId: user.profileId ?? null } as unknown as Record<string, unknown>;
  } catch (_error) {
    return { db, user: null, orgId: null, profileId: null } as unknown as Record<string, unknown>;
  }
}
