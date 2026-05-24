// @playa-os/auth — Clerk auth utilities + PlayaOS JWT verifier (PLA-490).
// Server-only; no client-side imports.

export type { AdminRole } from "./admin-roles";
export { ALL_ADMIN_ROLES, KNOWN_ADMIN_ROLES, normalizeAdminRoles } from "./admin-roles";
export { AuthError, ForbiddenError, OrgContextError, ProfileNotFoundError } from "./errors";
export type { AuthMiddlewareOptions } from "./middleware";
export { authMiddleware, createRouteMatcher } from "./middleware";
export { auth, currentUser } from "./server";
export type {
  SupabaseAuthConfig,
  SupabaseJwtClaims,
  SupabaseOrgContextClaims,
  SupabaseOrgContextResult,
  SupabaseVerifyResult,
} from "./supabase";
export {
  extractBearerToken,
  looksLikeSupabaseJwt,
  supabaseClaimsToOrgContext,
  verifySupabaseJwt,
} from "./supabase";
export type { ScopeName, TokenClaims, VerifyOptions, VerifyResult } from "./types";
export { MAX_TTL_SECONDS } from "./types";
// PlayaOS IdP JWT verifier (added in PLA-490). Full implementation lands in T10.
export { verifyPlayaOSToken } from "./verify";
