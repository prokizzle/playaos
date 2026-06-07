"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { authorizeEmbed } from "./actions";

interface AuthorizeClientProps {
  campKey: string;
  origin: string;
  signInHref: string;
  signUpHref: string;
  ssoCallbackPath: string;
}

type Phase = "loading" | "sign-in" | "signing-in" | "error";

export function AuthorizeClient({
  campKey,
  origin,
  signInHref,
  signUpHref: _signUpHref,
  ssoCallbackPath: _ssoCallbackPath,
}: AuthorizeClientProps) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const attemptedRef = useRef(false);

  const attemptAuth = useCallback(async () => {
    if (attemptedRef.current) return;
    attemptedRef.current = true;
    setPhase("signing-in");

    try {
      const result = await authorizeEmbed(campKey);

      if (result.success) {
        // postMessage the token to the opener with strict origin
        if (window.opener) {
          window.opener.postMessage({ type: "PLAYAOS_AUTH", token: result.token, profileId: result.profileId }, origin);
        }
        // Allow up to 1s for postMessage delivery before closing the popup.
        setTimeout(() => window.close(), 1000);
      } else if (result.error === "Not authenticated") {
        // No Supabase session yet — redirect to login page
        setPhase("sign-in");
      } else {
        setPhase("error");
        setError(result.error);
      }
    } catch (err) {
      setPhase("error");
      setError(err instanceof Error ? err.message : "Authentication failed");
    }
  }, [campKey, origin]);

  // Auto-attempt auth on mount — if the user already has a Supabase session
  // in this popup's cookie jar (e.g., they logged in on a prior page but
  // haven't authorized this camp yet), we can skip the form entirely.
  useEffect(() => {
    // Small delay to let Supabase cookies propagate from the login flow
    const t = setTimeout(() => attemptAuth(), 500);
    return () => clearTimeout(t);
  }, [attemptAuth]);

  if (phase === "signing-in") {
    return (
      <div style={{ padding: "2rem", textAlign: "center" }}>
        <p>Signing you in...</p>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div style={{ padding: "2rem", textAlign: "center" }}>
        <p style={{ color: "red" }}>{error ?? "Authentication failed"}</p>
        <button
          type="button"
          onClick={() => {
            if (window.opener) {
              window.opener.postMessage({ type: "PLAYAOS_AUTH_ERROR", error: error ?? "Unknown error" }, origin);
            }
            setTimeout(() => window.close(), 300);
          }}
          style={{ marginTop: "1rem" }}
        >
          Close
        </button>
      </div>
    );
  }

  // Phase "loading" → show nothing while we attempt auto-auth
  // Phase "sign-in" → redirect to the Supabase auth form
  if (phase === "sign-in") {
    // Redirect to login with embed-specific return path
    const returnTo = `/embed/authorize?camp_key=${encodeURIComponent(campKey)}&origin=${encodeURIComponent(origin)}`;
    const loginUrl = `${signInHref}?return_to=${encodeURIComponent(returnTo)}`;
    if (typeof window !== "undefined") {
      window.location.href = loginUrl;
      return null;
    }
  }

  // Default: show loading while we try auto-auth
  return (
    <div style={{ padding: "2rem", textAlign: "center" }}>
      <p>Loading...</p>
    </div>
  );
}
