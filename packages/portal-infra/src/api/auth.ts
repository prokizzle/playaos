import type { NextRequest } from "next/server";

import {
  extractBearerToken,
  looksLikeSupabaseJwt,
  supabaseClaimsToOrgContext,
  verifySupabaseJwt,
} from "@playa-os/auth";
import { isAccountDeletionPending } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema/profiles";
import { and, eq } from "drizzle-orm";

import { getRequestedOrgId } from "./auth-headers";
import type { AuthenticatedUserResult } from "./auth-types";

export { authenticateApiKeyRequest } from "./api-key-auth";
export type { ApiKeyAuthResult, AuthenticatedUserResult } from "./auth-types";
export { apiError, apiSuccess } from "./responses";

/**
 * Validates a Supabase JWT from Authorization header and returns the authenticated profile.
 * Uses middleware-forwarded org context for web traffic, or x-org-id for mobile clients.
 */
export async function getAuthenticatedUser(request: NextRequest): Promise<AuthenticatedUserResult> {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) {
    return { user: null, error: "Missing or invalid authorization header", status: 401 };
  }
  if (!looksLikeSupabaseJwt(token)) {
    return { user: null, error: "Invalid or expired token", status: 401 };
  }

  const supabaseResult = await verifySupabaseJwt(token);
  if (!supabaseResult.ok) {
    return { user: null, error: "Invalid or expired token", status: 401 };
  }

  if (await isAccountDeletionPending(supabaseResult.claims.sub)) {
    return { user: null, error: "Account deletion is pending or completed", status: 401 };
  }
  const orgContext = supabaseClaimsToOrgContext(supabaseResult.claims);
  if (!orgContext.ok) {
    return { user: null, error: "Invalid token: missing org context", status: 401 };
  }

  const requestedOrgId = getRequestedOrgId(request.headers);
  if (!requestedOrgId) {
    return { user: null, error: "Org context required", status: 400 };
  }
  if (requestedOrgId !== orgContext.context.orgId) {
    return { user: null, error: "Invalid org context", status: 401 };
  }

  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(
      eq(profiles.id, orgContext.context.profileId),
      eq(profiles.orgId, orgContext.context.orgId),
      eq(profiles.supabaseUserId, orgContext.context.supabaseUserId),
    ),
  });

  if (!profile) {
    return { user: null, error: "Profile not found", status: 401 };
  }

  if (profile.status === "inactive" || profile.status === "rejected") {
    return { user: null, error: "This membership is no longer active", status: 401 };
  }

  return { user: profile, error: null };
}
