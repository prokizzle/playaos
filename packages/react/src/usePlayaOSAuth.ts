"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Companion hook for {@link PlayaOSLogin} (PLA-573 T23). On the return-to page,
 * reads `?code=…&state=…` from the URL, validates state against sessionStorage,
 * and POSTs the code + PKCE verifier to the IdP `/api/auth/v1/exchange`
 * endpoint. Returns the resulting ID token (and cleans the URL on success).
 */
export function usePlayaOSAuth(opts: { authBaseUrl?: string; clientId: string }) {
  const [idToken, setIdToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // React Strict Mode (and re-renders) would otherwise fire this effect twice.
  // The PKCE verifier is single-use and cleared on success, so the second run
  // would either re-fire the (rejected) exchange or set state_mismatch.
  const consumed = useRef(false);

  useEffect(() => {
    if (consumed.current) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    if (!code) return;
    consumed.current = true;

    const verifier = sessionStorage.getItem("playaos_pkce_verifier");
    const expectedState = sessionStorage.getItem("playaos_state");
    if (!verifier || state !== expectedState) {
      setError("state_mismatch");
      return;
    }

    const redirectUri = sessionStorage.getItem("playaos_redirect_uri") ?? window.location.origin;
    sessionStorage.removeItem("playaos_pkce_verifier");
    sessionStorage.removeItem("playaos_state");
    sessionStorage.removeItem("playaos_redirect_uri");

    const base = opts.authBaseUrl ?? "https://auth.playaos.app";
    fetch(`${base}/api/auth/v1/exchange`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code,
        code_verifier: verifier,
        client_id: opts.clientId,
        redirect_uri: redirectUri,
      }),
    })
      .then(async (r) => {
        let body: { idToken?: string; error?: string } = {};
        try {
          body = (await r.json()) as { idToken?: string; error?: string };
        } catch {
          // Non-JSON response (e.g., HTML error page from a CDN). Fall through
          // to the !r.ok branch below with an empty body.
        }
        if (!r.ok) {
          setError(body.error ?? "exchange_failed");
          return;
        }
        if (body.error) {
          setError(body.error);
          return;
        }
        if (!body.idToken) {
          setError("exchange_failed");
          return;
        }
        setIdToken(body.idToken);
        // URL cleanup is best-effort — jsdom rejects cross-origin
        // replaceState, and some hosting environments lock down
        // history APIs. The token is already set; failure here
        // shouldn't surface as `exchange_failed` to the caller.
        try {
          const cleaned = new URL(window.location.href);
          cleaned.searchParams.delete("code");
          cleaned.searchParams.delete("state");
          window.history.replaceState(null, "", cleaned.toString());
        } catch {
          // ignore — leaves ?code= in the URL, which is harmless for
          // already-redeemed codes (the IdP rejects replay).
        }
      })
      .catch(() => setError("exchange_failed"));
  }, [opts.authBaseUrl, opts.clientId]);

  return { idToken, error };
}
