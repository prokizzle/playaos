/**
 * Schema + parser + storage helpers for the login-handoff sessionStorage blob.
 *
 * Used by both:
 * - Camp-scoped login form on `/c/[slug]/login` → consumed by `/c/[slug]/login/complete`
 * - Neutral platform form on `/login` and `/sign-up` → consumed by `/login/complete`
 *
 * The `slug: string | null` field distinguishes the two — non-null = camp,
 * null = neutral. Each consumer matches against the appropriate form and
 * clears storage after a successful handoff; cross-redirect branches pass
 * the blob through without clearing.
 */

import { parseStoredLoginParams, type StoredLoginParams } from "./stored-login-params-schema";

/** sessionStorage key for login handoff (`/sso-callback` → `/login/complete` or `/c/[slug]/login/complete`). */
export const STORED_LOGIN_PARAMS_STORAGE_KEY = "playaos.auth.login.params";

export { parseStoredLoginParams, type StoredLoginParams } from "./stored-login-params-schema";

/**
 * Clears the stored login handoff blob from sessionStorage. Safe to call when
 * sessionStorage is unavailable (privacy mode / policy) — the error is
 * intentionally swallowed.
 */
export function clearStoredLoginParams(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORED_LOGIN_PARAMS_STORAGE_KEY);
  } catch {
    // sessionStorage unavailable (privacy mode / policy)
  }
}

/**
 * Reads + parses the stored login handoff blob. Returns null when storage is
 * unavailable, empty, or contains malformed JSON.
 */
export function readStoredLoginParams(): StoredLoginParams | null {
  if (typeof window === "undefined") return null;
  try {
    return parseStoredLoginParams(window.sessionStorage.getItem(STORED_LOGIN_PARAMS_STORAGE_KEY));
  } catch {
    return null;
  }
}

/**
 * Serialize auth-flow params into a `?…` query string for the sign-in ↔
 * sign-up toggle links. `mode=session` is omitted because the receiver treats
 * absence as the default; only `mode=exchange` round-trips. Returns `""` when
 * no params are set.
 */
export function buildAuthFlowQueryString(params: {
  returnTo?: string | null;
  state?: string | null;
  codeChallenge?: string | null;
  mode?: "session" | "exchange";
  clientId?: string | null;
}): string {
  const qs = new URLSearchParams();
  if (params.returnTo) qs.set("return_to", params.returnTo);
  if (params.state) qs.set("state", params.state);
  if (params.codeChallenge) qs.set("code_challenge", params.codeChallenge);
  if (params.mode === "exchange") qs.set("mode", "exchange");
  if (params.clientId) qs.set("client_id", params.clientId);
  const s = qs.toString();
  return s ? `?${s}` : "";
}
