import { profiles } from "@playa-os/db/schema";
import type { Role } from "@playa-os/shared";
import type { FetchCreateContextFnOptions } from "@trpc/server/adapters/fetch";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";

import { dbAdmin } from "../lib/db";
import { UnauthenticatedError } from "../lib/errors";
import { type AuthUser, validateToken } from "../middleware/auth";
import { resolveOrgFromHost } from "../middleware/org-context";

/** User info extracted from JWT for tRPC context. Derives from AuthUser minus orgId. */
export type ContextUser = Omit<AuthUser, "orgId">;

/** The tRPC context available to all procedures */
export interface TRPCContext {
  dbAdmin: typeof dbAdmin;
  user: ContextUser | null;
  orgId: string | null;
  profileId: string | null;
}

// Re-exported so callers can type-annotate procedure inputs without importing from @playa-os/db directly.
export type { DbSchema } from "../lib/db";

function unauthenticatedContext(): Record<string, unknown> {
  return { dbAdmin, user: null, orgId: null, profileId: null } as unknown as Record<string, unknown>;
}

const PROFILE_ROLES = new Set<Role>(["applicant", "member", "admin", "super_admin"]);

function resolveProfileRole(profileRole: string | null, tokenRole: AuthUser["role"]): AuthUser["role"] {
  if (profileRole && PROFILE_ROLES.has(profileRole as Role)) return profileRole as Role;
  return tokenRole;
}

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
 * with dbAdmin, user, orgId, and profileId.
 */
export async function createContext(_opts: FetchCreateContextFnOptions, c: Context): Promise<Record<string, unknown>> {
  const authHeader = c.req.header("Authorization");

  if (!authHeader?.startsWith("Bearer ")) {
    return unauthenticatedContext();
  }

  const token = authHeader.slice(7);

  try {
    const authUser: AuthUser = await validateToken(token);

    const orgHost = c.req.header("x-org-host");
    const orgContext = orgHost ? await resolveOrgFromHost(orgHost) : null;
    const orgId = orgContext?.orgId ?? (!orgHost ? authUser.orgId : null);
    if (!orgId || !authUser.profileId) return unauthenticatedContext();

    const profile = await dbAdmin.query.profiles.findFirst({
      columns: { id: true, orgId: true, supabaseUserId: true, email: true, role: true },
      where: and(
        eq(profiles.id, authUser.profileId),
        eq(profiles.orgId, orgId),
        eq(profiles.supabaseUserId, authUser.sub),
      ),
    });
    if (!profile) return unauthenticatedContext();

    const user: ContextUser = {
      sub: authUser.sub,
      email: profile.email ?? authUser.email,
      role: resolveProfileRole(profile.role, authUser.role),
      profileId: profile.id,
    };

    return { dbAdmin, user, orgId, profileId: user.profileId ?? null } as unknown as Record<string, unknown>;
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      return unauthenticatedContext();
    }

    throw error;
  }
}
