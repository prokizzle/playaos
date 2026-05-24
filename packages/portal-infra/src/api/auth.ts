import { type NextRequest, NextResponse } from "next/server";

import { verifyToken } from "@clerk/backend";
import { extractBearerToken, supabaseClaimsToOrgContext, verifySupabaseJwt } from "@playa-os/auth";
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

function getSupabaseIssuer(): string | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  return supabaseUrl ? `${supabaseUrl.replace(/\/+$/, "")}/auth/v1` : null;
}

function decodeJwtPayload(token: string): unknown {
  const [, payload] = token.split(".");
  if (!payload) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function looksLikeSupabaseJwt(token: string): boolean {
  const issuer = getSupabaseIssuer();
  if (!issuer) return false;
  const payload = decodeJwtPayload(token);
  return typeof payload === "object" && payload !== null && "iss" in payload && payload.iss === issuer;
}

/**
 * Validates Supabase or Clerk JWT from Authorization header and returns the authenticated profile.
 * Used by API routes that serve the mobile app.
 */
export async function getAuthenticatedUser(request: NextRequest) {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) {
    return { user: null, error: "Missing or invalid authorization header" };
  }

  const supabaseResult = looksLikeSupabaseJwt(token) ? await verifySupabaseJwt(token) : null;
  if (supabaseResult?.ok) {
    const orgContext = supabaseClaimsToOrgContext(supabaseResult.claims);
    if (!orgContext.ok) {
      return { user: null, error: "Invalid token: missing org context" };
    }

    const profile = await db.query.profiles.findFirst({
      where: and(
        eq(profiles.id, orgContext.context.profileId),
        eq(profiles.orgId, orgContext.context.orgId),
        eq(profiles.supabaseUserId, orgContext.context.supabaseUserId),
      ),
    });

    if (!profile) {
      return { user: null, error: "Profile not found" };
    }

    return { user: profile, error: null };
  }

  try {
    const payload = await verifyToken(token, {
      // biome-ignore lint/style/noNonNullAssertion: CLERK_SECRET_KEY is required at startup
      secretKey: process.env.CLERK_SECRET_KEY!,
    });

    const clerkUserId = payload.sub;
    if (!clerkUserId) {
      return { user: null, error: "Invalid token: no subject" };
    }

    const profile = await db.query.profiles.findFirst({
      where: eq(profiles.clerkUserId, clerkUserId),
    });

    if (!profile) {
      return { user: null, error: "Profile not found" };
    }

    return { user: profile, error: null };
  } catch {
    return { user: null, error: "Invalid or expired token" };
  }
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
