import { headers } from "next/headers";

import {
  extractBearerToken,
  looksLikeSupabaseJwt,
  supabaseClaimsToOrgContext,
  verifySupabaseJwt,
} from "@playa-os/auth";
import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import { AuthError, NotFoundError } from "./errors";

interface SupabaseHeaderContext {
  orgId: string;
  profileId: string;
  supabaseUserId: string;
}

/**
 * Get authenticated user or throw AuthError.
 * Returns profile data for backward compatibility (callers use user.id, user.email).
 */
export async function requireAuth() {
  const headersList = await headers();
  const forwardedContext = await readForwardedSupabaseContext(headersList);
  const context = forwardedContext ?? (await readSupabaseBearerContext(headersList));

  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(
      eq(profiles.id, context.profileId),
      eq(profiles.orgId, context.orgId),
      eq(profiles.supabaseUserId, context.supabaseUserId),
    ),
  });
  if (!profile) throw AuthError.profileNotFound();
  if (profile.status === "inactive" || profile.status === "rejected") {
    throw new AuthError("This membership is no longer active");
  }

  return {
    id: profile.id,
    email: profile.email,
    role: profile.role,
    supabaseUserId: context.supabaseUserId,
  };
}

async function readForwardedSupabaseContext(headersList: Pick<Headers, "get">): Promise<SupabaseHeaderContext | null> {
  if (headersList.get("x-playaos-auth-provider") !== "supabase") return null;

  const orgId = headersList.get("x-playaos-org-id");
  const profileId = headersList.get("x-playaos-profile-id");
  const supabaseUserId = headersList.get("x-playaos-supabase-user-id");
  const token = headersList.get("x-playaos-supabase-token");
  if (!orgId || !profileId || !supabaseUserId) throw new AuthError("Invalid Supabase auth context");
  if (!token || !looksLikeSupabaseJwt(token)) throw new AuthError("Invalid Supabase auth context");

  const result = await verifySupabaseJwt(token);
  if (!result.ok) throw new AuthError("Invalid Supabase auth context");

  const orgContext = supabaseClaimsToOrgContext(result.claims);
  if (
    !orgContext.ok ||
    orgContext.context.orgId !== orgId ||
    orgContext.context.profileId !== profileId ||
    orgContext.context.supabaseUserId !== supabaseUserId
  ) {
    throw new AuthError("Invalid Supabase auth context");
  }

  return { orgId, profileId, supabaseUserId };
}

async function readSupabaseBearerContext(headersList: Pick<Headers, "get">): Promise<SupabaseHeaderContext> {
  const token = extractBearerToken(headersList.get("authorization"));
  if (!token || !looksLikeSupabaseJwt(token)) throw new AuthError("Missing or invalid authorization header");

  const result = await verifySupabaseJwt(token);
  if (!result.ok) throw new AuthError("Invalid Supabase token");

  const orgContext = supabaseClaimsToOrgContext(result.claims);
  if (!orgContext.ok) throw new AuthError("Invalid organization context");

  return orgContext.context;
}

/**
 * Unwrap a query result that might be null/undefined.
 * For use with Drizzle queries.
 */
export function unwrapQuery<T>(result: T | undefined | null, resourceName: string): T {
  if (result === undefined || result === null) {
    throw new NotFoundError(resourceName);
  }
  return result;
}
