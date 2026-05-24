"use client";

import { useCallback, useEffect } from "react";

import { buildAuthFlowQueryString, STORED_LOGIN_PARAMS_STORAGE_KEY } from "@/lib/stored-login-params";

import { SupabaseAuthForm } from "../../../supabase-auth-form";

interface CampSignUpFormProps {
  slug: string;
  brandingName: string;
  returnTo: string | undefined;
  state: string | undefined;
  codeChallenge: string | undefined;
  mode: "session" | "exchange";
  clientId: string | undefined;
}

export function CampSignUpForm({
  slug,
  brandingName,
  returnTo,
  state,
  codeChallenge,
  mode,
  clientId,
}: CampSignUpFormProps) {
  // Persist the same auth-flow params the login form would, so a user who
  // arrived via "Sign up" from /c/{slug}/login?... doesn't lose return_to /
  // exchange state when they finish sign-up and bounce through /complete.
  const storeLoginParams = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(
        STORED_LOGIN_PARAMS_STORAGE_KEY,
        JSON.stringify({
          slug,
          mode,
          returnTo: returnTo ?? null,
          state: state ?? null,
          codeChallenge: codeChallenge ?? null,
          clientId: clientId ?? null,
        }),
      );
    } catch {
      // sessionStorage disabled — same fallback as login form
    }
  }, [slug, mode, returnTo, state, codeChallenge, clientId]);

  useEffect(() => {
    storeLoginParams();
  }, [storeLoginParams]);

  const queryString = buildAuthFlowQueryString({ returnTo, state, codeChallenge, mode, clientId });

  return (
    <div className="mx-auto mt-12 flex max-w-md flex-col items-center gap-6">
      <SupabaseAuthForm
        title={`Sign in to ${brandingName}`}
        signUpTitle={`Apply to join ${brandingName}`}
        defaultView="sign-up"
        signUpHref={`/c/${slug}/sign-up${queryString}`}
        signInHref={`/c/${slug}/login${queryString}`}
        completePath={`/c/${slug}/login/complete`}
        emailRedirectToPath={`/c/${slug}/login/sso-callback${queryString}`}
        ssoCallbackPath={`/c/${slug}/login/sso-callback`}
        beforeCompleteRedirect={storeLoginParams}
        appleEnabled
        googleEnabled={false}
      />
    </div>
  );
}
