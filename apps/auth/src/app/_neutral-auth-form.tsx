"use client";

import { type ComponentProps, useEffect } from "react";

import { useRouter } from "next/navigation";

import { ClerkLoaded, ClerkLoading, SignIn, SignUp, useAuth } from "@clerk/nextjs";
import { LoginCard } from "@playaos/auth-ui";

import { STORED_LOGIN_PARAMS_STORAGE_KEY } from "@/lib/stored-login-params";

interface NeutralAuthFormProps {
  defaultView: NonNullable<ComponentProps<typeof LoginCard>["defaultView"]>;
  /** Path the user should land on after sign-in completes (e.g., `"/"`).
   *  Sanitized + validated by `sanitizeSessionRelativePath` at consume time;
   *  the form just persists it verbatim. */
  returnTo: string | null;
}

// Feature flag: opt INTO the custom @playaos/auth-ui LoginCard. Default is
// native Clerk <SignIn />/<SignUp /> because the custom UI has a known set
// of Clerk-v7 API mismatches (e.g., useSignIn().errors shape changed) that
// produce silent failures. Set NEXT_PUBLIC_USE_CUSTOM_LOGIN_UI=true once
// the custom UI is verified end-to-end.
const USE_CUSTOM_LOGIN_UI = process.env.NEXT_PUBLIC_USE_CUSTOM_LOGIN_UI === "true";

export function NeutralAuthForm({ defaultView, returnTo }: NeutralAuthFormProps) {
  const router = useRouter();
  const { isSignedIn, isLoaded: authLoaded } = useAuth();

  useEffect(() => {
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

  // Bounce already-signed-in repeat visitors to /login/complete so the
  // sessionStorage params (return_to, exchange state) get consumed —
  // mirrors LoginCard's internal effect on the custom branch.
  useEffect(() => {
    if (authLoaded && isSignedIn) {
      router.push("/login/complete");
    }
  }, [authLoaded, isSignedIn, router]);

  // Preserve `return_to` when switching between sign-in and sign-up so the
  // destination is not silently dropped on view toggle. Recomputed on every
  // render — cheap, and tracks `returnTo` prop changes automatically.
  const queryString = returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : "";

  if (USE_CUSTOM_LOGIN_UI) {
    return (
      <LoginCard
        title="Sign in to PlayaOS"
        signUpTitle="Sign up for PlayaOS"
        defaultView={defaultView}
        googleEnabled
        appleEnabled={false}
        passkeysEnabled
        signUpHref={`/sign-up${queryString}`}
        signInHref={`/login${queryString}`}
        redirectUrl="/login/complete"
        signUpRedirectUrl="/login/complete"
        ssoCallbackUrl="/login/sso-callback"
      />
    );
  }

  // Default: native Clerk components. routing="hash" keeps internal sign-in
  // state in the URL fragment (e.g., /login#/factor-one) so we don't need a
  // catch-all page. "virtual" would be cleaner but isn't accepted by the
  // SignIn/SignUp component types in this @clerk/nextjs version.
  // OAuth callbacks still flow through /login/sso-callback per the existing
  // <AuthenticateWithRedirectCallback /> page + Clerk dashboard config.
  return (
    <>
      <ClerkLoading>
        <div className="text-base-content/70 text-sm">Loading sign-in…</div>
      </ClerkLoading>
      <ClerkLoaded>
        {defaultView === "sign-up" ? (
          <SignUp routing="hash" signInUrl={`/login${queryString}`} forceRedirectUrl="/login/complete" />
        ) : (
          <SignIn routing="hash" signUpUrl={`/sign-up${queryString}`} forceRedirectUrl="/login/complete" />
        )}
      </ClerkLoaded>
    </>
  );
}
