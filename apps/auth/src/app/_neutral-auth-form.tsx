"use client";

import { useCallback, useEffect } from "react";

import { STORED_LOGIN_PARAMS_STORAGE_KEY } from "@/lib/stored-login-params";

import { SupabaseAuthForm } from "./supabase-auth-form";

interface NeutralAuthFormProps {
  defaultView: "sign-in" | "sign-up";
  /** Path the user should land on after sign-in completes (e.g., `"/"`).
   *  Sanitized + validated by `sanitizeSessionRelativePath` at consume time;
   *  the form just persists it verbatim. */
  returnTo: string | null;
}

export function NeutralAuthForm({ defaultView, returnTo }: NeutralAuthFormProps) {
  const storeLoginParams = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(
        STORED_LOGIN_PARAMS_STORAGE_KEY,
        JSON.stringify({
          slug: null,
          mode: "session",
          returnTo,
          state: null,
          codeChallenge: null,
          clientId: null,
        }),
      );
    } catch (err) {
      // sessionStorage disabled (Safari private mode, locked-down env).
      // The downstream /login/complete page detects this via missing params
      // and surfaces an error to the user — but log here too for telemetry.
      // biome-ignore lint/suspicious/noConsole: client-side observability
      console.error("[auth-app]", "session storage write failed", err);
    }
  }, [returnTo]);

  useEffect(() => {
    storeLoginParams();
  }, [storeLoginParams]);

  // Preserve `return_to` when switching between sign-in and sign-up so the
  // destination is not silently dropped on view toggle. Recomputed on every
  // render — cheap, and tracks `returnTo` prop changes automatically.
  const queryString = returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : "";

  return (
    <SupabaseAuthForm
      title="Sign in to PlayaOS"
      signUpTitle="Sign up for PlayaOS"
      defaultView={defaultView}
      signUpHref={`/sign-up${queryString}`}
      signInHref={`/login${queryString}`}
      completePath="/login/complete"
      emailRedirectToPath={`/login/sso-callback${queryString}`}
      ssoCallbackPath="/login/sso-callback"
      beforeCompleteRedirect={storeLoginParams}
      appleEnabled
      googleEnabled={false}
    />
  );
}
