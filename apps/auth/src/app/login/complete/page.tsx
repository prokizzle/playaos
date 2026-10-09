"use client";

import { useEffect, useRef, useState } from "react";

import { platformAppUrl } from "@/lib/host-url";
import { sanitizeSessionRelativePath } from "@/lib/session-relative-path";
import { clearStoredLoginParams, readStoredLoginParams, type StoredLoginParams } from "@/lib/stored-login-params";

import { resolveNeutralLoginRedirect } from "../actions";

/** `return_to` paths served by this auth app (not the platform host). */
const AUTH_LOCAL_RETURN_TO_PREFIXES = ["/oauth/", "/account/delete"] as const;

function readNeutralLoginParamsFromUrl(searchParams: URLSearchParams): StoredLoginParams | null {
  const returnTo = searchParams.get("return_to");
  if (!returnTo && !searchParams.has("direct")) return null;
  return {
    slug: null,
    mode: "session",
    returnTo,
    state: null,
    codeChallenge: null,
    clientId: null,
  };
}

// Neutral complete page (no slug). Consumes session-mode handoff params
// stored by NeutralAuthForm and bounces the signed-in user back to
// `app.{BASE_DOMAIN}` (the platform host). Exchange-mode is camp-scoped
// only, so the neutral flow always takes the session-mode branch —
// there's no `completeLogin` server-action call here.
export default function NeutralCompleteLoginPage() {
  const [error, setError] = useState<string | null>(null);
  // Strict Mode fires effects twice. The first run consumes storage + sets
  // window.location.href; the second would otherwise read empty storage and
  // flash the "browser blocked session storage" error before the redirect
  // completes. Track consumption with a ref so the second run no-ops.
  const consumed = useRef(false);

  useEffect(() => {
    if (consumed.current) return;
    const params =
      readStoredLoginParams() ??
      (typeof window !== "undefined"
        ? readNeutralLoginParamsFromUrl(new URLSearchParams(window.location.search))
        : null);

    if (!params) {
      consumed.current = true;
      void resolveNeutralLoginRedirect().then((result) => {
        if (result.ok) {
          window.location.href = result.redirectTo;
          return;
        }
        // No stored params and no authenticated user — either sessionStorage is
        // unavailable (Safari private mode, locked-down environments) OR the
        // page was opened directly without going through the sign-in form.
        // biome-ignore lint/suspicious/noConsole: client-side observability
        console.error("[auth-app]", "No stored login params on /login/complete");
        setError(
          "Sign-in could not be completed. This usually means session storage was blocked or the page was opened directly. Please return to the sign-in screen and try again.",
        );
      });
      return;
    }

    consumed.current = true;

    // Stored params from a camp-scoped flow should be consumed by the
    // camp `/c/{slug}/login/complete` page, not this neutral one. Hand
    // off rather than recreating the camp flow here.
    // NOTE: do NOT clear storage before the cross-redirect — the destination
    // page is the consumer; clearing here destroys the params it needs.
    if (params.slug) {
      window.location.href = `/c/${params.slug}/login/complete`;
      return;
    }

    // Neutral direct-login flow: no return_to means choose platform vs camp
    // based on linked profiles. Explicit return_to still means the user came
    // from platform and should go back to that platform path.
    if (!params.returnTo) {
      void resolveNeutralLoginRedirect().then((result) => {
        if (result.ok) {
          clearStoredLoginParams();
          window.location.href = result.redirectTo;
          return;
        }
        clearStoredLoginParams();
        setError("Sign-in could not be completed. Please return to the sign-in screen and try again.");
      });
      return;
    }

    // Neutral platform flow: bounce to `app.{BASE_DOMAIN}{return_to}`.
    const sanitized = sanitizeSessionRelativePath(params.returnTo);
    if (params.returnTo && !sanitized) {
      // biome-ignore lint/suspicious/noConsole: client-side observability
      console.warn("[auth-app]", "rejected unsafe returnTo:", params.returnTo);
    }
    const next = sanitized ?? "/";
    // Some return_to targets are auth-app-local routes (e.g. the OAuth consent
    // screen at `/oauth/consent`) — they live on this host, not the platform
    // host. Navigate same-origin instead of bouncing to `app.{BASE_DOMAIN}`,
    // which would 404.
    if (AUTH_LOCAL_RETURN_TO_PREFIXES.some((prefix) => next.startsWith(prefix))) {
      clearStoredLoginParams();
      window.location.href = next;
      return;
    }
    const target = platformAppUrl(next);
    if (target === null) {
      // biome-ignore lint/suspicious/noConsole: client-side observability
      console.error("[auth-app]", "Invalid NEXT_PUBLIC_BASE_DOMAIN; refusing cross-host redirect");
      // Clear the now-unusable blob so a later page load doesn't keep
      // re-triggering this error cycle. Mirrors the camp page's behavior.
      clearStoredLoginParams();
      setError("Sign-in could not be completed because of a configuration issue. Please contact support.");
      return;
    }
    clearStoredLoginParams();
    window.location.href = target;
  }, []);

  if (error) {
    return (
      <main className="mx-auto mt-12 max-w-md px-4 text-center">
        <h1 className="font-bold text-error text-xl">Sign-in error</h1>
        <p className="mt-2 text-base-content/70 text-sm">{error}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto mt-12 max-w-md px-4 text-center">
      <span className="loading loading-spinner loading-lg" />
      <p className="mt-4 text-base-content/70 text-sm">Completing sign-in…</p>
    </main>
  );
}
