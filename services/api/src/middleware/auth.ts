import type { Role } from "@playa-os/shared";
import type { Context, MiddlewareHandler } from "hono";
import { createRemoteJWKSet, decodeJwt, jwtVerify } from "jose";

import { UnauthenticatedError } from "../lib/errors.js";

const COGNITO_REGION = process.env.AWS_REGION || "us-east-1";
const COGNITO_USER_POOL_ID = process.env.COGNITO_USER_POOL_ID;

/**
 * User info extracted from JWT claims.
 * Mirrors the canonical DecodedToken from @playa-os/auth.
 */
export interface AuthUser {
  sub: string;
  email: string;
  orgId: string | null;
  role: Role | null;
  profileId: string | null;
}

/** Cached JWKS key set — created once, reused across requests */
let cachedJWKS: ReturnType<typeof createRemoteJWKSet> | null = null;

/**
 * Returns the cached Cognito JWKS key set. Returns null when
 * COGNITO_USER_POOL_ID is not configured (dev mode).
 */
function getJWKS(): ReturnType<typeof createRemoteJWKSet> | null {
  if (!cachedJWKS && COGNITO_USER_POOL_ID) {
    const jwksUrl = `https://cognito-idp.${COGNITO_REGION}.amazonaws.com/${COGNITO_USER_POOL_ID}/.well-known/jwks.json`;
    cachedJWKS = createRemoteJWKSet(new URL(jwksUrl));
  }
  return cachedJWKS;
}

/**
 * Auth middleware for Hono REST routes.
 *
 * Validates Bearer token from Authorization header using Cognito JWKS.
 * Falls back to decode-without-verification when COGNITO_USER_POOL_ID
 * is not set (local development).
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

/**
 * Validate and decode a JWT token against Cognito JWKS.
 *
 * When COGNITO_USER_POOL_ID is set, verifies signature and issuer.
 * Supports both Cognito access tokens and ID tokens.
 * Falls back to decode-without-verification for local dev.
 */
export async function validateToken(token: string): Promise<AuthUser> {
  const keySet = getJWKS();

  if (!keySet) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("COGNITO_USER_POOL_ID must be set in production");
    }
    return decodeWithoutVerification(token);
  }

  try {
    const issuer = `https://cognito-idp.${COGNITO_REGION}.amazonaws.com/${COGNITO_USER_POOL_ID}`;
    const { payload } = await jwtVerify(token, keySet, { issuer });

    if (!payload.sub) {
      throw new UnauthenticatedError("Token missing subject claim");
    }

    return extractClaims(payload);
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      throw error;
    }
    const detail = error instanceof Error ? error.message : "unknown error";
    throw new UnauthenticatedError(`Token validation failed: ${detail}`);
  }
}

/**
 * Decode a JWT without signature verification.
 * Used only in development when COGNITO_USER_POOL_ID is not configured.
 */
function decodeWithoutVerification(token: string): AuthUser {
  try {
    const claims = decodeJwt(token);

    if (!claims.sub) {
      throw new UnauthenticatedError("Token missing subject claim");
    }

    return extractClaims(claims);
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      throw error;
    }
    throw new UnauthenticatedError("Invalid token: failed to decode JWT");
  }
}

/**
 * Extract AuthUser fields from JWT claims.
 * Handles both access token and ID token claim shapes,
 * including custom attributes set by pre-token-generation trigger.
 */
function extractClaims(claims: Record<string, unknown>): AuthUser {
  return {
    sub: claims.sub as string,
    email: ((claims.email || claims["custom:email"]) as string) ?? "",
    orgId: (claims["custom:org_id"] as string) ?? (claims["custom:orgId"] as string) ?? null,
    role: (claims["custom:role"] as Role) ?? null,
    profileId: (claims["custom:profile_id"] as string) ?? (claims["custom:profileId"] as string) ?? null,
  };
}

/** Helper to get the authenticated user from Hono context */
export function getUser(c: Context): AuthUser {
  const user = c.get("user") as AuthUser | undefined;
  if (!user) {
    throw new UnauthenticatedError("No authenticated user in context");
  }
  return user;
}
