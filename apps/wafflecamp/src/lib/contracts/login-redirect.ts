/**
 * Login redirect flow contract
 *
 * Defines constants, paths, and helpers for the auth redirect flow:
 * - Login page stores ?redirect= URL in cookie for cross-app auth (e.g. camp-list → waffles-admin → back)
 * - Magic link / OAuth redirect to /auth/callback
 * - Callback reads cookie and profile, then redirects by role or to external URL
 *
 * Use these constants and helpers so redirect targets stay consistent and validatable.
 */

import { getCampListUrl } from "@/lib/camp-list/config";

import { requires } from "./index";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Cookie name for storing post-login redirect URL (cross-app auth) */
export const AUTH_REDIRECT_COOKIE_NAME = "auth_redirect";

/** Cookie TTL in seconds (10 minutes) - enough to complete auth flow */
export const AUTH_REDIRECT_COOKIE_MAX_AGE = 600;

/** Path the auth provider (Supabase) redirects to after sign-in */
export const AUTH_CALLBACK_PATH = "/auth/callback";

/** Login path - used for error redirects */
export const LOGIN_PATH = "/login";

/** Query param for redirect URL on login page (?redirect=...) */
export const REDIRECT_QUERY_PARAM = "redirect";

/** Error param for login page (?error=auth_failed) */
export const LOGIN_ERROR_PARAM = "error";

/** Value for auth failure */
export const LOGIN_ERROR_AUTH_FAILED = "auth_failed";

/** Value for expired or already-used auth links */
export const LOGIN_ERROR_AUTH_EXPIRED = "auth_expired";

/**
 * Value for a lost PKCE code verifier — the sign-in link was opened in a different browser/device
 * than it was started in (or storage was cleared). Distinct from auth_failed so we can tell the
 * user to reopen the link in the same browser, instead of a generic "try again".
 */
export const LOGIN_ERROR_AUTH_RESTART = "auth_restart";

/** Value for a PlayaOS sign-in the user declined on the consent screen (ADR-102 step 5). */
export const LOGIN_ERROR_ACCESS_DENIED = "access_denied";

/**
 * user_metadata key + value stamped on a user created via the application funnel.
 *
 * The auth callback reads `user.user_metadata[AUTH_FLOW_METADATA_KEY] === AUTH_FLOW_APPLY` to skip
 * the not-registered divert for brand-new applicants (who have no application row yet when they
 * click their first magic link). Stored on the user record rather than the redirect URL so it
 * survives Supabase's redirect-URL allow-list matching, query-string stripping, and cross-device
 * magic links. It is UX routing only (not an access control), so a user-settable field is fine.
 */
export const AUTH_FLOW_METADATA_KEY = "auth_flow";
export const AUTH_FLOW_APPLY = "apply";

// ---------------------------------------------------------------------------
// Internal redirect paths (post-login by role)
// ---------------------------------------------------------------------------

/** Allowed internal redirect paths after login (no profile = apply, else by role) */
export const INTERNAL_REDIRECT_PATHS = ["/apply", "/apply/status", "/admin/dashboard", "/member/dashboard"] as const;

export type InternalRedirectPath = (typeof INTERNAL_REDIRECT_PATHS)[number];

/** Path when no profile exists (new user) */
export const REDIRECT_PATH_NO_PROFILE: InternalRedirectPath = "/apply";

/** Path for admin */
export const REDIRECT_PATH_ADMIN: InternalRedirectPath = "/admin/dashboard";

/** Path for active members */
export const REDIRECT_PATH_MEMBER_ACTIVE: InternalRedirectPath = "/member/dashboard";

/** Default path for applicants / inactive members */
export const REDIRECT_PATH_DEFAULT: InternalRedirectPath = "/apply/status";

/**
 * Path shown to a signed-in account that has no portal membership and no application on file.
 * Reached via resolveAuthDestination() (not getRedirectPathForProfile, which stays pure).
 */
export const NOT_REGISTERED_PATH = "/auth/not-registered";

// ---------------------------------------------------------------------------
// Role types (for redirect decision)
// ---------------------------------------------------------------------------

// Keep aligned with ADMIN_LEVEL_ROLES in @/lib/queries/profiles — "super_admin" is a live,
// assignable role. Omitting it here would route super_admins to /apply/status (and, via
// resolveAuthDestination, to the not-registered page) instead of the admin portal.
const ADMIN_ROLES = ["admin", "super_admin"] as const;

/**
 * Profile statuses that grant access to the member portal.
 * "approved" is included because vetted members who have been refunded (active → approved)
 * should return to the portal to re-pay, not be funnelled back through the application flow.
 */
const MEMBER_PORTAL_STATUSES = new Set(["active", "approved"]);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build the full auth callback URL for magic link / OAuth (origin + /auth/callback).
 */
export function getAuthCallbackUrl(origin: string): string {
  requires(origin.length > 0, "origin must not be empty");
  const base = origin.replace(/\/$/, "");
  return `${base}${AUTH_CALLBACK_PATH}`;
}

/**
 * Return the internal redirect path for a profile (role + status).
 * Use this in the auth callback so redirect targets are defined in one place.
 */
export function getRedirectPathForProfile(profile: {
  role: string | null;
  status?: string | null;
}): InternalRedirectPath {
  if (!profile.role) {
    return REDIRECT_PATH_NO_PROFILE;
  }
  if (ADMIN_ROLES.includes(profile.role as (typeof ADMIN_ROLES)[number])) {
    return REDIRECT_PATH_ADMIN;
  }
  if (profile.role === "member" && MEMBER_PORTAL_STATUSES.has(profile.status ?? "")) {
    return REDIRECT_PATH_MEMBER_ACTIVE;
  }
  return REDIRECT_PATH_DEFAULT;
}

/**
 * Parse and validate the auth_redirect cookie value from a Cookie header.
 * Returns the decoded URL or null if missing/invalid.
 */
export function parseRedirectCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;

  const regex = new RegExp(`${AUTH_REDIRECT_COOKIE_NAME}=([^;]+)`);
  const match = cookieHeader.match(regex);
  if (!match) return null;

  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/**
 * Check if an internal path is one of the allowed redirect targets.
 */
export function isAllowedInternalRedirectPath(path: string): path is InternalRedirectPath {
  return (INTERNAL_REDIRECT_PATHS as readonly string[]).includes(path);
}

/**
 * Internal relative paths (prefix-matched) allowed as post-login redirect targets.
 * These are relative paths with dynamic query params (e.g. /oauth/consent?authorization_id=...).
 */
const ALLOWED_INTERNAL_REDIRECT_PREFIXES = ["/oauth/consent"] as const;

/**
 * Check if a relative URL is an allowed internal redirect target (prefix match).
 * Only accepts paths starting with a known safe prefix — not absolute URLs.
 */
export function isAllowedInternalRelativePath(url: string): boolean {
  if (url.startsWith("http://") || url.startsWith("https://")) return false;
  return ALLOWED_INTERNAL_REDIRECT_PREFIXES.some((prefix) => url === prefix || url.startsWith(`${prefix}?`));
}

/**
 * Allowed origins for external redirect (e.g. camp-list). Prevents open redirect.
 * Add origins that may send users to login with ?redirect=<their URL>.
 * The Camp List origin comes from `NEXT_PUBLIC_CAMP_LIST_URL` (see `allowedExternalOrigins`).
 */
const ALLOWED_EXTERNAL_ORIGINS = [
  "https://wafflecamp.com",
  "https://app.wafflecamp.com",
  "https://preview.wafflecamp.com",
  "http://localhost:3000",
  "https://local.wafflecamp.com",
];

function allowedExternalOrigins(): string[] {
  const campListUrl = getCampListUrl();
  return campListUrl ? [...ALLOWED_EXTERNAL_ORIGINS, new URL(campListUrl).origin] : ALLOWED_EXTERNAL_ORIGINS;
}

/**
 * Check if a URL is from an allowed origin for external redirect.
 */
export function isAllowedExternalRedirectUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const origin = u.origin;
    return allowedExternalOrigins().some(
      (allowed) => origin === allowed || origin === allowed.replace("https", "http"),
    );
  } catch {
    return false;
  }
}

/**
 * Validate external redirect URL and return it, or null if invalid.
 * Use before redirecting to cookie-stored URL to avoid open redirect.
 */
export function getValidExternalRedirectUrl(cookieHeader: string | null): string | null {
  const url = parseRedirectCookie(cookieHeader);
  if (!url) return null;
  return isAllowedExternalRedirectUrl(url) ? url : null;
}

/**
 * Validate any redirect URL from the auth_redirect cookie — external or internal relative.
 * Replaces getValidExternalRedirectUrl() where internal relative paths (e.g. /oauth/consent)
 * also need to be honoured.
 */
export function getValidRedirectUrl(cookieHeader: string | null): string | null {
  const url = parseRedirectCookie(cookieHeader);
  if (!url) return null;
  return isAllowedExternalRedirectUrl(url) || isAllowedInternalRelativePath(url) ? url : null;
}

/**
 * Validate a `?redirect=` query value on the login page (same allowlist as post-login cookie redirect).
 */
export function getValidLoginRedirectFromQuery(redirectParam: string | undefined | null): string | null {
  if (!redirectParam || typeof redirectParam !== "string") return null;
  const trimmed = redirectParam.trim();
  if (!trimmed) return null;
  if (isAllowedExternalRedirectUrl(trimmed)) return trimmed;
  if (isAllowedInternalRelativePath(trimmed)) return trimmed;
  const pathOnly = trimmed.split("?")[0] ?? trimmed;
  if (pathOnly.startsWith("/") && !pathOnly.startsWith("//") && isAllowedInternalRedirectPath(pathOnly)) {
    return trimmed;
  }
  return null;
}

/**
 * Build login URL with optional error param.
 */
export function getLoginUrl(origin: string, error?: string): string {
  const base = origin.replace(/\/$/, "");
  if (error) {
    return `${base}${LOGIN_PATH}?${LOGIN_ERROR_PARAM}=${encodeURIComponent(error)}`;
  }
  return `${base}${LOGIN_PATH}`;
}

/**
 * Assert that a string is a valid internal redirect path.
 */
export function requireInternalRedirectPath(path: string, name: string): asserts path is InternalRedirectPath {
  requires(
    isAllowedInternalRedirectPath(path),
    `${name} must be one of [${INTERNAL_REDIRECT_PATHS.join(", ")}], got: ${path}`,
  );
}
