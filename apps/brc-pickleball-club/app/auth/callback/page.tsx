"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { safeNext } from "@/lib/playaos/redirect-safe";

function computeInitialError({
  code,
  stateParam,
  errorParam,
}: {
  code: string | null;
  stateParam: string | null;
  errorParam: string | null;
}): string | null {
  // IdP returned an error directly (e.g. user denied).
  if (errorParam) return errorParam;
  if (!code || !stateParam) return "missing-code-or-state";
  if (typeof window === "undefined") return null;
  // CSRF guard: state must match what <PlayaOSLogin> stashed pre-redirect.
  const expectedState = sessionStorage.getItem("playaos_state");
  if (!expectedState || expectedState !== stateParam) return "state-mismatch";
  const codeVerifier = sessionStorage.getItem("playaos_pkce_verifier");
  const redirectUri = sessionStorage.getItem("playaos_redirect_uri");
  if (!codeVerifier || !redirectUri) return "missing-pkce-state";
  return null;
}

function CallbackInner() {
  const router = useRouter();
  const params = useSearchParams();
  const code = params.get("code");
  const stateParam = params.get("state");
  const errorParam = params.get("error");

  const ran = useRef(false);
  // Initialize synchronously from URL + sessionStorage — avoids the
  // react-hooks/set-state-in-effect lint failure that fires when we
  // setError synchronously inside the effect body. The async fetch below
  // still calls setError from a .catch(), which is fine (asynchronous).
  const [error, setError] = useState<string | null>(() =>
    computeInitialError({ code, stateParam, errorParam }),
  );

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    if (typeof window === "undefined") return;

    // Any synchronous error condition was caught by the useState initializer;
    // if it produced an error we never reach the async exchange below.
    if (computeInitialError({ code, stateParam, errorParam }) !== null) return;

    // Safe to read — initializer guaranteed these are present.
    const codeVerifier = sessionStorage.getItem("playaos_pkce_verifier")!;
    const redirectUri = sessionStorage.getItem("playaos_redirect_uri")!;
    // Where to land after the cookie is set. BRC's /sign-in stashed this.
    const nextPath = safeNext(sessionStorage.getItem("brc_post_auth_next"));

    // Hand the code + PKCE verifier to our server route, which runs
    // exchangeCode() and sets the HttpOnly cookie. We never see the idToken.
    void (async () => {
      try {
        const res = await fetch("/api/auth/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code, codeVerifier, redirectUri }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { reason?: string };
          // Signed in to PlayaOS but not a BRC member (wrong org / applicant) → dedicated page.
          if (res.status === 403 && body.reason === "not-brc-member") {
            // Clean up sessionStorage before bouncing out of the flow.
            sessionStorage.removeItem("playaos_pkce_verifier");
            sessionStorage.removeItem("playaos_state");
            sessionStorage.removeItem("playaos_redirect_uri");
            sessionStorage.removeItem("brc_post_auth_next");
            router.replace("/admin-403");
            return;
          }
          // PKCE code already used / expired (back-button, stale callback URL,
          // refresh after success). Recoverable — bounce back to /sign-in so
          // PlayaOSLogin can mint a fresh code instead of showing a dead error.
          if (body.reason === "code-used-or-expired") {
            sessionStorage.removeItem("playaos_pkce_verifier");
            sessionStorage.removeItem("playaos_state");
            sessionStorage.removeItem("playaos_redirect_uri");
            router.replace(
              "/sign-in?return_to=" + encodeURIComponent(nextPath),
            );
            return;
          }
          throw new Error(body.reason ?? `session ${res.status}`);
        }
        // Clean up — once the cookie is set, nothing else in sessionStorage
        // is useful to us, and leaving it there leaks the PKCE verifier.
        sessionStorage.removeItem("playaos_pkce_verifier");
        sessionStorage.removeItem("playaos_state");
        sessionStorage.removeItem("playaos_redirect_uri");
        sessionStorage.removeItem("brc_post_auth_next");
        router.replace(nextPath);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [code, stateParam, errorParam, router]);

  if (error) return errorView(error);

  return (
    <main className="mx-auto max-w-md px-6 py-16 text-center text-court">
      Signing you in…
    </main>
  );
}

function errorView(message: string) {
  return (
    <main className="mx-auto max-w-md px-6 py-16 text-court">
      <p>Sign-in failed: {message}</p>
      <a className="mt-4 inline-block underline" href="/sign-in">
        Try again
      </a>
    </main>
  );
}

export default function CallbackPage() {
  return (
    <Suspense>
      <CallbackInner />
    </Suspense>
  );
}
