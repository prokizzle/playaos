"use client";

import { useEffect } from "react";

import { useRouter } from "next/navigation";

import { ClerkLoaded, ClerkLoading, SignIn, useAuth } from "@clerk/nextjs";
import { LoginCard } from "@playaos/auth-ui";

import { buildAuthFlowQueryString, STORED_LOGIN_PARAMS_STORAGE_KEY } from "@/lib/stored-login-params";

// Opt INTO the custom @playaos/auth-ui LoginCard. Default is native Clerk
// <SignIn /> for the same reason as the neutral surface — the custom UI
// has Clerk-v7 API mismatches that produce silent failures.
const USE_CUSTOM_LOGIN_UI = process.env.NEXT_PUBLIC_USE_CUSTOM_LOGIN_UI === "true";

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
  const router = useRouter();
  const { isSignedIn, isLoaded: authLoaded } = useAuth();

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

  // Mirror LoginCard's signed-in handoff so the native <SignIn /> branch
  // also bounces already-signed-in users into /complete (which consumes
  // sessionStorage params and routes onward to returnTo / exchange).
  // Without this, Clerk's prebuilt sign-in component sends repeat visitors
  // to its configured home URL and the stored params are dropped.
  useEffect(() => {
    if (authLoaded && isSignedIn) {
      router.push(`/c/${props.slug}/login/complete`);
    }
  }, [authLoaded, isSignedIn, props.slug, router]);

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

  if (USE_CUSTOM_LOGIN_UI) {
    return (
      <div className="mx-auto mt-12 flex max-w-md flex-col items-center gap-6">
        <LoginCard
          title={`Sign in to ${props.brandingName}`}
          // Per-camp Clerk feature toggles will land in PLA-573 (admin settings).
          // For now, expose OAuth + passkeys broadly — Clerk dashboard enables them.
          googleEnabled
          appleEnabled={false}
          passkeysEnabled
          signUpHref={`/c/${props.slug}/sign-up${queryString}`}
          signUpLabel="Apply to join"
          signInHref={`/c/${props.slug}/login${queryString}`}
          redirectUrl={`/c/${props.slug}/login/complete`}
          ssoCallbackUrl={`/c/${props.slug}/login/sso-callback`}
        />
        {props.legalCopy ? <p className="px-4 text-center text-base-content/60 text-xs">{props.legalCopy}</p> : null}
      </div>
    );
  }

  return (
    <div className="mx-auto mt-12 flex max-w-md flex-col items-center gap-6">
      <ClerkLoading>
        <div className="text-base-content/70 text-sm">Loading sign-in…</div>
      </ClerkLoading>
      <ClerkLoaded>
        <SignIn
          routing="hash"
          signUpUrl={`/c/${props.slug}/sign-up${queryString}`}
          forceRedirectUrl={`/c/${props.slug}/login/complete`}
        />
      </ClerkLoaded>
      {props.legalCopy ? <p className="px-4 text-center text-base-content/60 text-xs">{props.legalCopy}</p> : null}
    </div>
  );
}
