"use client";

import { useEffect } from "react";

import { useRouter } from "next/navigation";

import { ClerkLoaded, ClerkLoading, SignUp, useAuth } from "@clerk/nextjs";
import { LoginCard } from "@playaos/auth-ui";

import { buildAuthFlowQueryString, STORED_LOGIN_PARAMS_STORAGE_KEY } from "@/lib/stored-login-params";

interface CampSignUpFormProps {
  slug: string;
  brandingName: string;
  returnTo: string | undefined;
  state: string | undefined;
  codeChallenge: string | undefined;
  mode: "session" | "exchange";
  clientId: string | undefined;
}

const USE_CUSTOM_LOGIN_UI = process.env.NEXT_PUBLIC_USE_CUSTOM_LOGIN_UI === "true";

export function CampSignUpForm({
  slug,
  brandingName,
  returnTo,
  state,
  codeChallenge,
  mode,
  clientId,
}: CampSignUpFormProps) {
  const router = useRouter();
  const { isSignedIn, isLoaded: authLoaded } = useAuth();

  // Persist the same auth-flow params the login form would, so a user who
  // arrived via "Sign up" from /c/{slug}/login?... doesn't lose return_to /
  // exchange state when they finish sign-up and bounce through /complete.
  useEffect(() => {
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

  // Mirror LoginCard's signed-in handoff in the native <SignUp /> branch
  // so repeat visitors land on /complete instead of Clerk's default home.
  useEffect(() => {
    if (authLoaded && isSignedIn) {
      router.push(`/c/${slug}/login/complete`);
    }
  }, [authLoaded, isSignedIn, slug, router]);

  const queryString = buildAuthFlowQueryString({ returnTo, state, codeChallenge, mode, clientId });

  if (USE_CUSTOM_LOGIN_UI) {
    return (
      <div className="mx-auto mt-12 flex max-w-md flex-col items-center gap-6">
        <LoginCard
          title={`Sign in to ${brandingName}`}
          signUpTitle={`Apply to join ${brandingName}`}
          defaultView="sign-up"
          googleEnabled
          appleEnabled={false}
          passkeysEnabled
          signUpHref={`/c/${slug}/sign-up${queryString}`}
          signInHref={`/c/${slug}/login${queryString}`}
          redirectUrl={`/c/${slug}/login/complete`}
          signUpRedirectUrl={`/c/${slug}/login/complete`}
          ssoCallbackUrl={`/c/${slug}/login/sso-callback`}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto mt-12 flex max-w-md flex-col items-center gap-6">
      <ClerkLoading>
        <div className="text-base-content/70 text-sm">Loading sign-up…</div>
      </ClerkLoading>
      <ClerkLoaded>
        <SignUp
          routing="hash"
          signInUrl={`/c/${slug}/login${queryString}`}
          forceRedirectUrl={`/c/${slug}/login/complete`}
        />
      </ClerkLoaded>
    </div>
  );
}
