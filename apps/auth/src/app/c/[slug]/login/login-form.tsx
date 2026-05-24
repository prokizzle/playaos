"use client";

import { useCallback, useEffect } from "react";

import { buildAuthFlowQueryString, STORED_LOGIN_PARAMS_STORAGE_KEY } from "@/lib/stored-login-params";

import { SupabaseAuthForm } from "../../../supabase-auth-form";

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
// them after Supabase's OAuth round-trip clears the URL.
const STORAGE_KEY = STORED_LOGIN_PARAMS_STORAGE_KEY;

export function CampLoginForm(props: CampLoginFormProps) {
  // Persist the auth-flow params so /sso-callback can finish the flow
  // after Supabase's OAuth round-trip. `/login/complete` reads these and clears them.
  const storeLoginParams = useCallback(() => {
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

  useEffect(() => {
    storeLoginParams();
  }, [storeLoginParams]);

  // Preserve auth-flow params across the sign-in ↔ sign-up toggle. Without
  // this, clicking "Sign up" drops return_to / exchange state and the sign-up
  // page would re-persist the sessionStorage blob with nulls, breaking the
  // handoff at /complete.
  const queryString = buildAuthFlowQueryString({
    returnTo: props.returnTo,
    state: props.state,
    codeChallenge: props.codeChallenge,
    mode: props.mode,
    clientId: props.clientId,
  });

  return (
    <div className="mx-auto mt-12 flex max-w-md flex-col items-center gap-6">
      <SupabaseAuthForm
        title={`Sign in to ${props.brandingName}`}
        signUpTitle={`Apply to join ${props.brandingName}`}
        defaultView="sign-in"
        signUpHref={`/c/${props.slug}/sign-up${queryString}`}
        signInHref={`/c/${props.slug}/login${queryString}`}
        completePath={`/c/${props.slug}/login/complete`}
        emailRedirectToPath={`/c/${props.slug}/login/sso-callback${queryString}`}
        ssoCallbackPath={`/c/${props.slug}/login/sso-callback`}
        beforeCompleteRedirect={storeLoginParams}
        appleEnabled
        googleEnabled={false}
      />
      {props.legalCopy ? <p className="px-4 text-center text-base-content/60 text-xs">{props.legalCopy}</p> : null}
    </div>
  );
}
