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

const AUTH_POPUP_ORIGIN = "https://auth.playaos.app";
const AUTH_POPUP_URL = `${AUTH_POPUP_ORIGIN}/embed/authorize`;
const POPUP_WIDTH = 480;
const POPUP_HEIGHT = 640;
const MESSAGE_TIMEOUT_MS = 120_000; // 2min — user may need time to sign up

let _token: string | null = null;
let _profileId: string | null = null;

/** Current auth state. Call getToken() to verify freshness. */
export function getAuthState(): { token: string | null; profileId: string | null } {
  return { token: _token, profileId: _profileId };
}

/** Get current token, or null if not authenticated. */
export function getToken(): string | null {
  return _token;
}

/** Set token (called by popup flow handler). */
export function setToken(token: string, profileId: string): void {
  _token = token;
  _profileId = profileId;
}

/** Clear auth state (logout). */
export function clearAuth(): void {
  _token = null;
  _profileId = null;
}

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
  const url = `${AUTH_POPUP_URL}?camp_key=${encodeURIComponent(campKey)}&origin=${encodeURIComponent(callerOrigin)}`;

  const popup = window.open(
    url,
    "playaos-auth",
    `popup,width=${POPUP_WIDTH},height=${POPUP_HEIGHT},left=${(screen.width - POPUP_WIDTH) / 2},top=${(screen.height - POPUP_HEIGHT) / 2}`,
  );

  if (!popup) {
    return Promise.reject(new Error("Auth popup blocked — allow popups for this site"));
  }

  return new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Auth popup timed out"));
    }, MESSAGE_TIMEOUT_MS);

    function handleMessage(event: MessageEvent): void {
      // Strict origin validation — only accept messages from our auth domain.
      if (event.origin !== AUTH_POPUP_ORIGIN) return;
      // Validate message source — reject cross-tab injection from other auth tabs.
      if (event.source !== popup) return;

      if (event.data?.type === "PLAYAOS_AUTH" && typeof event.data?.token === "string") {
        cleanup();
        _token = event.data.token;
        _profileId = event.data.profileId ?? null;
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
