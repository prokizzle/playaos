"use client";

import { useEffect } from "react";

import { LoginCard } from "@playaos/auth-ui";

import { STORED_LOGIN_PARAMS_STORAGE_KEY } from "@/lib/stored-login-params";

interface CampSignUpFormProps {
  slug: string;
  brandingName: string;
}

export function CampSignUpForm({ slug, brandingName }: CampSignUpFormProps) {
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(
        STORED_LOGIN_PARAMS_STORAGE_KEY,
        JSON.stringify({
          slug,
          mode: "session",
          returnTo: null,
          state: null,
          codeChallenge: null,
          clientId: null,
        }),
      );
    } catch {
      // sessionStorage disabled — same fallback as login form
    }
  }, [slug]);

  return (
    <div className="mx-auto mt-12 flex max-w-md flex-col items-center gap-6">
      <LoginCard
        title={`Sign in to ${brandingName}`}
        signUpTitle={`Apply to join ${brandingName}`}
        defaultView="sign-up"
        googleEnabled
        appleEnabled={false}
        passkeysEnabled
        signUpHref={`/c/${slug}/sign-up`}
        signInHref={`/c/${slug}/login`}
        redirectUrl={`/c/${slug}/login/complete`}
        signUpRedirectUrl={`/c/${slug}/login/complete`}
        ssoCallbackUrl={`/c/${slug}/login/sso-callback`}
      />
    </div>
  );
}
