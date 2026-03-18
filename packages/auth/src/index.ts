// @playa-os/auth — Cognito-based auth utilities
// Replaces Clerk auth across Platform, Portal, and API services.

// --- Client-side auth ---
export {
  confirmForgotPassword,
  confirmSignUp,
  exchangeAuthorizationCode,
  federatedSignIn,
  forgotPassword,
  globalSignOut,
  refreshToken,
  resendConfirmationCode,
  signIn,
  signOut,
  signUp,
} from "./client";
// --- Config ---
export { cognitoConfig } from "./cognito-config";
// --- Errors ---
export {
  AuthError,
  InvalidTokenError,
  OrgContextError,
  ProfileNotFoundError,
  SessionExpiredError,
} from "./errors";
export type { VerifiedCognitoToken } from "./jwt";
// --- JWT ---
export {
  decodeToken,
  extractCustomClaims,
  extractUser,
  resetJwksCache,
  verifyCognitoToken,
} from "./jwt";
// --- Middleware ---
export { authMiddleware, createRouteMatcher } from "./middleware";
// --- Server-side auth helpers ---
export {
  auth,
  requireOrgContext,
  requirePortalAuth,
  validateBearerToken,
} from "./server";
export type { CookieStore } from "./session";
// --- Session ---
export {
  clearSession,
  getAccessToken,
  getIdToken,
  getSession,
  refreshSession,
  setSession,
} from "./session";
// --- Types ---
export type {
  AuthContext,
  AuthMiddlewareOptions,
  AuthResult,
  CognitoCustomClaims,
  CognitoTokens,
  CognitoUser,
  DecodedToken,
  PlatformAuth,
} from "./types";
export { AUTH_COOKIES } from "./types";
