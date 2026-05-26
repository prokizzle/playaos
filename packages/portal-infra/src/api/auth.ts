import { type NextRequest, NextResponse } from "next/server";

import {
  extractBearerToken,
  looksLikeSupabaseJwt,
  supabaseClaimsToOrgContext,
  verifySupabaseJwt,
} from "@playa-os/auth";
import {
  type ApiKeyContext,
  type ApiKeyScope,
  InsufficientScopeError,
  InvalidApiKeyError,
  validateApiKey,
} from "@playa-os/db";
import { db } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

type AuthenticatedProfile = typeof profiles.$inferSelect;

export type AuthenticatedUserResult =
  | { user: AuthenticatedProfile; error: null; status?: never }
  | { user: null; error: string; status: 400 | 401 };

function getRequestedOrgId(request: NextRequest): string | null {
  const forwardedOrgId = request.headers.get("x-playaos-org-id")?.trim();
  if (forwardedOrgId) return forwardedOrgId;

  const mobileOrgId = request.headers.get("x-org-id")?.trim();
  if (mobileOrgId) return mobileOrgId;

  return null;
}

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

  const orgContext = supabaseClaimsToOrgContext(supabaseResult.claims);
  if (!orgContext.ok) {
    return { user: null, error: "Invalid token: missing org context", status: 401 };
  }

  const requestedOrgId = getRequestedOrgId(request);
  if (!requestedOrgId) {
    return { user: null, error: "Org context required", status: 400 };
  }
  if (requestedOrgId !== orgContext.context.orgId) {
    return { user: null, error: "Invalid org context", status: 401 };
  }

  const profile = await db.query.profiles.findFirst({
    where: and(
      eq(profiles.id, orgContext.context.profileId),
      eq(profiles.orgId, orgContext.context.orgId),
      eq(profiles.supabaseUserId, orgContext.context.supabaseUserId),
    ),
  });

  if (!profile) {
    return { user: null, error: "Profile not found", status: 401 };
  }

  return { user: profile, error: null };
}

export type ApiKeyAuthResult =
  | { ctx: ApiKeyContext; error: null; status?: never }
  | { ctx: null; error: string; status: 401 | 403 | 500 };

/**
 * Validates a PlayaOS API key from the Authorization: Bearer header.
 * Used by REST endpoints callable from the MCP server.
 *
 * Requires the key to have the specified scope; returns 403 on scope failure.
 */
export async function authenticateApiKeyRequest(
  request: NextRequest,
  requiredScope: ApiKeyScope,
): Promise<ApiKeyAuthResult> {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return { ctx: null, error: "Missing or invalid authorization header", status: 401 };
  }
  const rawKey = authHeader.slice(7);
  try {
    const ctx = await validateApiKey(rawKey);
    if (!ctx.scopes.includes(requiredScope)) {
      throw new InsufficientScopeError(requiredScope);
    }
    return { ctx, error: null };
  } catch (err) {
    if (err instanceof InvalidApiKeyError) {
      return { ctx: null, error: err.message, status: 401 };
    }
    if (err instanceof InsufficientScopeError) {
      return { ctx: null, error: err.message, status: 403 };
    }
    logError(err, { action: "authenticateApiKeyRequest" });
    return { ctx: null, error: "Authentication error", status: 500 };
  }
}

/**
 * Standard error response for API routes
 */
export function apiError(message: string, status: number, headers?: Record<string, string>) {
  return NextResponse.json({ error: message }, { status, headers });
}

/**
 * Standard success response for API routes
 */
export function apiSuccess<T>(data: T, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(data, { status, headers });
}
