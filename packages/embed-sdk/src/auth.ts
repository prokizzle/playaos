/**
 * Popup OAuth authentication for embed widgets.
 *
 * Flow:
 * 1. Widget calls openAuthPopup(campKey)
 * 2. Popup opens at auth.playaos.app/embed/authorize?camp_key=xxx
 * 3. User authenticates via Supabase in the popup
 * 4. Popup postMessages { type: "PLAYAOS_AUTH", token: "..." } to opener
 * 5. openAuthPopup resolves with the token
 * 6. Token stored in memory (not localStorage — cross-origin sessions
 *    shouldn't persist beyond page load)
 */

import {
  AUTH_MESSAGE_TIMEOUT_MS,
  buildAuthPopupFeatures,
  buildAuthPopupUrl,
  PLAYAOS_AUTH_POPUP_ORIGIN,
} from "./auth-popup";
import { getToken, isExpiring, setToken } from "./auth-state";

export { clearAuth, getAuthState, getToken, isExpired, isExpiring, setToken } from "./auth-state";

/**
 * Open the auth popup and wait for the postMessage token.
 *
 * Returns the embed JWT on success, or rejects on timeout/cancel.
 *
 * Origin validation: only accepts postMessage from auth.playaos.app.
 * The caller's own origin is passed so the popup can validate the opener.
 */
export function openAuthPopup(campKey: string): Promise<string> {
  const callerOrigin = window.location.origin;
  const url = buildAuthPopupUrl(campKey, callerOrigin);

  const popup = window.open(url, "playaos-auth", buildAuthPopupFeatures(screen));

  if (!popup) {
    return Promise.reject(new Error("Auth popup blocked — allow popups for this site"));
  }

  return new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Auth popup timed out"));
    }, AUTH_MESSAGE_TIMEOUT_MS);

    function handleMessage(event: MessageEvent): void {
      // Strict origin validation — only accept messages from our auth domain.
      if (event.origin !== PLAYAOS_AUTH_POPUP_ORIGIN) return;
      // Validate message source — reject cross-tab injection from other auth tabs.
      if (event.source !== popup) return;

      if (event.data?.type === "PLAYAOS_AUTH" && typeof event.data?.token === "string") {
        cleanup();
        const expiresAt = typeof event.data.expiresAt === "number" ? event.data.expiresAt : null;
        setToken(event.data.token, event.data.profileId ?? null, expiresAt);
        resolve(event.data.token);
      } else if (event.data?.type === "PLAYAOS_AUTH_ERROR") {
        cleanup();
        reject(new Error(event.data.error ?? "Authentication failed"));
      }
    }

    function handleClosed(): void {
      cleanup();
      reject(new Error("Auth popup closed before completing"));
    }

    let cleanup = function cleanupFn(): void {
      clearTimeout(timeout);
      window.removeEventListener("message", handleMessage);
      if (!popup?.closed) popup?.close();
    };

    window.addEventListener("message", handleMessage);

    // Detect popup closed without completing (poll every 500ms)
    const closedCheck = setInterval(() => {
      if (popup?.closed) {
        clearInterval(closedCheck);
        handleClosed();
      }
    }, 500);

    // Override cleanup to also clear the interval
    const _origCleanup = cleanup;
    cleanup = () => {
      clearInterval(closedCheck);
      _origCleanup();
    };
  });
}

const refreshInFlight = new Map<string, Promise<string>>();

/**
 * Refresh the embed session by re-running the auth popup (PLA-806). The embed JWT is a short-lived
 * 15-min token; when it nears expiry the SDK mints a fresh one. Single-flight **per camp key**:
 * concurrent callers for the same camp dedupe onto one popup (a page with multiple widgets for
 * different camps keeps their refreshes distinct). If the Supabase session is still alive the popup
 * auto-completes with no login UI (just a ~1s flash); otherwise the user re-authenticates. Rejects if
 * the popup is blocked/closed.
 *
 * Must be invoked from a user gesture — browsers block `window.open` without user activation.
 */
export function refreshAuth(campKey: string): Promise<string> {
  const existing = refreshInFlight.get(campKey);
  if (existing) return existing;
  const pending = openAuthPopup(campKey).finally(() => {
    refreshInFlight.delete(campKey);
  });
  refreshInFlight.set(campKey, pending);
  return pending;
}

/**
 * Return a token that is not within `bufferSec` of expiry — refreshing via the popup if the current
 * one is missing or expiring (proactive refresh, PLA-806). Widgets call this at the start of a
 * user-gesture handler before an authed request; call it synchronously from the gesture (do not await
 * anything before it) so the refresh popup keeps the user-activation that lets it open.
 */
export function ensureFreshToken(campKey: string, bufferSec = 60): Promise<string> {
  const current = getToken();
  if (current !== null && !isExpiring(bufferSec)) return Promise.resolve(current);
  return refreshAuth(campKey);
}
