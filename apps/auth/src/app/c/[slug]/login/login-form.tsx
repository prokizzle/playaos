"use client";

import { useEffect } from "react";

import { LoginCard } from "@playaos/auth-ui";

import { STORED_LOGIN_PARAMS_STORAGE_KEY } from "@/lib/stored-login-params";

export interface CampLoginFormProps {
  slug: string;
  brandingName: string;
  legalCopy: string | null;
  returnTo: string | undefined;
  state: string | undefined;
  codeChallenge: string | undefined;
  mode: "session" | "exchange";
  clientId: string | undefined;
}

// Key under which we persist the mode params so /sso-callback can read
// them after Clerk's OAuth round-trip clears the URL.
const STORAGE_KEY = STORED_LOGIN_PARAMS_STORAGE_KEY;

export function CampLoginForm(props: CampLoginFormProps) {
  // Persist the auth-flow params so /sso-callback can finish the flow
  // after Clerk's OAuth round-trip. `/login/complete` reads these and clears them.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          slug: props.slug,
          mode: props.mode,
          returnTo: props.returnTo ?? null,
          state: props.state ?? null,
          codeChallenge: props.codeChallenge ?? null,
          clientId: props.clientId ?? null,
        }),
      );
    } catch {
      // sessionStorage disabled (private mode etc.) — caller will get a
      // session-mode fallback at the redirect step.
    }
  }, [props.slug, props.mode, props.returnTo, props.state, props.codeChallenge, props.clientId]);

  return (
    <div className="mx-auto mt-12 flex max-w-md flex-col items-center gap-6">
      <LoginCard
        title={`Sign in to ${props.brandingName}`}
        // Per-camp Clerk feature toggles will land in PLA-573 (admin settings).
        // For now, expose OAuth + passkeys broadly — Clerk dashboard enables them.
        googleEnabled
        appleEnabled={false}
        passkeysEnabled
        signUpHref={`/c/${props.slug}/sign-up`}
        signUpLabel="Apply to join"
        signInHref={`/c/${props.slug}/login`}
        redirectUrl={`/c/${props.slug}/login/complete`}
        ssoCallbackUrl={`/c/${props.slug}/login/sso-callback`}
      />
      {props.legalCopy ? <p className="px-4 text-center text-base-content/60 text-xs">{props.legalCopy}</p> : null}
    </div>
  );
}
