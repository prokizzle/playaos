import type { Role } from "@playa-os/shared";

/**
 * Canonical decoded JWT token type.
 * All services should use this (or a derived alias) for JWT-decoded user info.
 */
export interface DecodedToken {
  sub: string;
  email: string;
  orgId: string | null;
  role: Role | null;
  profileId: string | null;
}

/**
 * Core auth context returned by requireOrgContext() and requirePortalAuth().
 * Shape mirrors the current Clerk-based context for easier migration.
 *
 * This is the "fully resolved" type — all fields are non-null after
 * org context and profile have been resolved.
 */
export interface AuthContext {
  /** Internal org ID from the `orgs` table */
  orgId: string;
  /** Internal profile ID from the `profiles` table */
  profileId: string;
  /** @deprecated Use profileId instead */
  userId: string;
  /** Cognito user pool sub (UUID). Replaces clerkUserId. */
  cognitoSub: string;
  /** Profile role from the DB (e.g. "admin", "super_admin", "member") */
  role: Role;
  /** Profile email address */
  email: string;
}

/**
 * Lightweight auth info for platform routes that don't need org context.
 * Returned by auth().
 */
export interface PlatformAuth {
  userId: string | null;
  cognitoSub: string | null;
  email: string | null;
}

/**
 * Result of a client-side auth operation (signIn, signUp, etc.).
 * Discriminated union on `success` (and `confirmationRequired` / `tokens` for success variants).
 */
export type AuthResult =
  | { success: true; tokens: CognitoTokens }
  | { success: true; confirmationRequired: true }
  | { success: true }
  | { success: false; error: string };

/**
 * Token set returned by Cognito after successful authentication.
 */
export interface CognitoTokens {
  accessToken: string;
  idToken: string;
  refreshToken: string;
}

/**
 * Decoded Cognito user from JWT claims.
 * Extends the base DecodedToken fields with emailVerified.
 */
export interface CognitoUser extends Pick<DecodedToken, "sub" | "email"> {
  emailVerified: boolean;
}

/**
 * Custom JWT claims added by the pre-token-generation Lambda trigger.
 */
export interface CognitoCustomClaims {
  "custom:orgId"?: string;
  "custom:role"?: string;
  "custom:profileId"?: string;
}

/**
 * Options for the auth middleware.
 */
export interface AuthMiddlewareOptions {
  /** Routes that do not require authentication (glob patterns) */
  publicRoutes?: string[];
  /** Routes that the middleware should skip entirely (glob patterns) */
  ignoredRoutes?: string[];
}

/**
 * Cookie names used for session management.
 */
export const AUTH_COOKIES = {
  ACCESS_TOKEN: "playa_access_token",
  ID_TOKEN: "playa_id_token",
  REFRESH_TOKEN: "playa_refresh_token",
} as const;
