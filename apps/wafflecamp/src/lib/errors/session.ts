/**
 * Edge-safe session error utilities.
 *
 * This module has NO imports from next/headers or other Node.js-only APIs so it
 * can be safely imported by middleware, which runs in the Edge Runtime.
 */

/**
 * Returns true when the Supabase error signals a dead/stale session that cannot
 * be recovered — invalid refresh token, bad JWT, or explicit invalid_grant.
 */
export const isDeadSessionError = (error: { code?: string; message?: string } | null | undefined): boolean =>
  error?.code === "refresh_token_not_found" ||
  error?.code === "bad_jwt" ||
  error?.code === "invalid_grant" ||
  error?.message?.toLowerCase()?.includes("invalid refresh token") === true;
