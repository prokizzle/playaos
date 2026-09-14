/**
 * Login redirect flow contract
 *
 * Defines constants, paths, and helpers for the auth redirect flow:
 * - Login page stores ?redirect= URL in cookie for cross-app auth
 * - Magic link / OAuth redirect to /auth/callback
 * - Callback reads cookie and profile, then redirects by role or to external URL
 *
 * Use these constants and helpers so redirect targets stay consistent and validatable.
 */

import { getCampBranding } from "../config/camp";
import { requires } from "./index";
import { isAdminRole, PROFILE_ROLE } from "./profile-role";
import { PROFILE_STATUS } from "./profile-status";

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

// ---------------------------------------------------------------------------
// Internal redirect paths (post-login by role)
// ---------------------------------------------------------------------------

/** Allowed internal redirect paths after login (no profile = apply, else by role) */
export const INTERNAL_REDIRECT_PATHS = ["/apply", "/apply/status", "/admin/dashboard", "/member/dashboard"] as const;

export type InternalRedirectPath = (typeof INTERNAL_REDIRECT_PATHS)[number];

/** Path when no profile exists (new user) */
export const REDIRECT_PATH_NO_PROFILE: InternalRedirectPath = "/apply";

/** Path for admin / super_admin */
export const REDIRECT_PATH_ADMIN: InternalRedirectPath = "/admin/dashboard";

/** Path for active members */
export const REDIRECT_PATH_MEMBER_ACTIVE: InternalRedirectPath = "/member/dashboard";

/** Default path for applicants / inactive members */
export const REDIRECT_PATH_DEFAULT: InternalRedirectPath = "/apply/status";

// ---------------------------------------------------------------------------
// Role types (for redirect decision)
// ---------------------------------------------------------------------------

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
  if (isAdminRole(profile.role)) {
    return REDIRECT_PATH_ADMIN;
  }
  if (profile.role === PROFILE_ROLE.member && profile.status === PROFILE_STATUS.active) {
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

/** Dev/local origins always allowed for external redirect. */
const DEV_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"];

/**
 * Normalize an arbitrary URL-ish string to its origin (`scheme://host[:port]`),
 * stripping path/query/hash. Returns null for invalid input — callers should
 * filter nulls out of the allowed list.
 */
function toOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * Static allowed origins for external redirect. Built from NEXT_PUBLIC_APP_URL and
 * optional ALLOWED_REDIRECT_ORIGINS (comma-separated break-glass overlay).
 *
 * Verified org custom domains are **not** included here — pass them as
 * `extraOrigins` to `isAllowedExternalRedirectUrl` (exact match only; ADR-090).
 *
 * Every entry is normalized to a parsed origin so comparisons against
 * `new URL(url).origin` are exact-match — a configured `https://example.com/app`
 * matches requests to `https://example.com`, not the literal string with `/app`.
 */
export function getAllowedExternalOrigins(): string[] {
  const appUrl = getCampBranding().appUrl;
  const envExtra = process.env.ALLOWED_REDIRECT_ORIGINS
    ? process.env.ALLOWED_REDIRECT_ORIGINS.split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const fromApp = appUrl ? [appUrl, appUrl.replace(/^https:/, "http:")] : [];
  return [...DEV_ORIGINS, ...fromApp, ...envExtra].map(toOrigin).filter((origin): origin is string => origin !== null);
}

function originAllowedWithHttpDowngrade(origin: string, allowedList: readonly string[]): boolean {
  return allowedList.some((allowed) => origin === allowed || origin === allowed.replace(/^https:/, "http:"));
}

/**
 * Check if a URL is from an allowed origin for external redirect.
 * `extraOrigins` (verified custom domains) match **exactly** — no HTTPS→HTTP downgrade.
 * Static/env allowlist still permits http for local/dev overlays.
 */
export function isAllowedExternalRedirectUrl(url: string, extraOrigins: readonly string[] = []): boolean {
  try {
    const u = new URL(url);
    const origin = u.origin;
    const exactExtra = extraOrigins.map(toOrigin).filter((o): o is string => o !== null);
    if (exactExtra.includes(origin)) return true;
    return originAllowedWithHttpDowngrade(origin, getAllowedExternalOrigins());
  } catch {
    return false;
  }
}

/**
 * Validate external redirect URL and return it, or null if invalid.
 * Use before redirecting to cookie-stored URL to avoid open redirect.
 */
export function getValidExternalRedirectUrl(
  cookieHeader: string | null,
  extraOrigins: readonly string[] = [],
): string | null {
  const url = parseRedirectCookie(cookieHeader);
  if (!url) return null;
  return isAllowedExternalRedirectUrl(url, extraOrigins) ? url : null;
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
