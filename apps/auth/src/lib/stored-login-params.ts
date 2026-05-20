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

/** sessionStorage key for login handoff (`/sso-callback` → `/login/complete` or `/c/[slug]/login/complete`). */
export const STORED_LOGIN_PARAMS_STORAGE_KEY = "playaos.auth.login.params";

export interface StoredLoginParams {
  /** Camp slug for camp-scoped flows; `null` for the neutral platform-host flow. */
  slug: string | null;
  mode: "session" | "exchange";
  returnTo: string | null;
  state: string | null;
  codeChallenge: string | null;
  clientId: string | null;
}

function isStoredLoginParams(raw: unknown): raw is StoredLoginParams {
  if (raw === null || typeof raw !== "object") return false;
  const o = raw as Record<string, unknown>;
  // `slug` is interpolated into redirect URLs (`/c/${slug}/login/complete`) —
  // constrain to lowercase alphanumerics + hyphens so a corrupted blob can't
  // inject path segments or other URL fragments.
  if (o.slug !== null && (typeof o.slug !== "string" || !/^[a-z0-9-]+$/.test(o.slug))) {
    return false;
  }
  if (o.mode !== "session" && o.mode !== "exchange") return false;
  if (o.returnTo !== null && typeof o.returnTo !== "string") return false;
  if (o.state !== null && typeof o.state !== "string") return false;
  if (o.codeChallenge !== null && typeof o.codeChallenge !== "string") return false;
  if (o.clientId !== null && typeof o.clientId !== "string") return false;
  // Exchange mode is camp-scoped — reject blobs that combine exchange with a null slug.
  if (o.mode === "exchange" && o.slug === null) return false;
  return true;
}

/** Parse stored handoff blob from sessionStorage (`null`/`""` ⇒ null). Invalid JSON/shape ⇒ null. */
export function parseStoredLoginParams(raw: string | null): StoredLoginParams | null {
  if (raw === null || raw === "") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isStoredLoginParams(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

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
