import { createRemoteJWKSet, type JWTPayload, jwtVerify } from "jose";

import { cognitoConfig } from "./cognito-config";
import { InvalidTokenError, SessionExpiredError } from "./errors";
import type { CognitoCustomClaims, CognitoUser } from "./types";

/**
 * Cached JWKS fetcher. jose handles caching and rotation internally
 * when using createRemoteJWKSet.
 */
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(cognitoConfig.jwksUrl));
  }
  return jwks;
}

/**
 * Decoded and validated JWT payload with Cognito-specific claims.
 */
export interface VerifiedCognitoToken extends JWTPayload, CognitoCustomClaims {
  sub: string;
  email?: string;
  email_verified?: boolean;
  token_use?: "access" | "id";
  "cognito:username"?: string;
}

/**
 * Verify a Cognito JWT (access or ID token).
 *
 * - Validates signature against the Cognito JWKS endpoint
 * - Checks issuer and expiration
 * - Returns decoded payload
 *
 * @throws {InvalidTokenError} if the token is malformed or signature is invalid
 * @throws {SessionExpiredError} if the token has expired
 */
export async function verifyCognitoToken(token: string): Promise<VerifiedCognitoToken> {
  try {
    const { payload } = await jwtVerify(token, getJwks(), {
      issuer: cognitoConfig.issuer,
    });

    return payload as VerifiedCognitoToken;
  } catch (error: unknown) {
    if (error instanceof Error) {
      // jose throws specific error codes for expired tokens
      if (error.message.includes("expired") || error.message.includes("ERR_JWT_EXPIRED")) {
        throw new SessionExpiredError();
      }
    }
    throw new InvalidTokenError();
  }
}

/**
 * Extract a CognitoUser from a verified ID token payload.
 */
export function extractUser(payload: VerifiedCognitoToken): CognitoUser {
  return {
    sub: payload.sub,
    email: payload.email ?? "",
    emailVerified: payload.email_verified ?? false,
  };
}

/**
 * Extract custom claims (orgId, role, profileId) from a verified token.
 * These are set by the pre-token-generation Lambda trigger.
 */
export function extractCustomClaims(payload: VerifiedCognitoToken): CognitoCustomClaims {
  return {
    "custom:orgId": payload["custom:orgId"],
    "custom:role": payload["custom:role"],
    "custom:profileId": payload["custom:profileId"],
  };
}

/**
 * Decode a JWT without verification (for inspecting claims client-side).
 * DO NOT use this for authorization decisions on the server.
 */
export function decodeToken(token: string): VerifiedCognitoToken | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    return payload as VerifiedCognitoToken;
  } catch {
    return null;
  }
}

/**
 * Reset the cached JWKS (useful for testing).
 */
export function resetJwksCache(): void {
  jwks = null;
}
