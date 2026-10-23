"use client";

import { PlayaOSLogin } from "@playaos/react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { safeNext } from "@/lib/playaos/redirect-safe";
import { getActiveClientId } from "@/lib/playaos/oauth-client";

function SignInInner() {
  const params = useSearchParams();
  const returnTo = safeNext(params.get("return_to"));

  // Stash where the user wanted to go BEFORE handing off to the IdP.
  // We can't append it to the OAuth returnTo URL — only the bare callback
  // path is registered as a redirect_uri in PlayaOS. The /auth/callback page
  // reads this back after the exchange completes.
  useEffect(() => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem("brc_post_auth_next", returnTo);
    }
  }, [returnTo]);

  const clientId = getActiveClientId();
  const slug = process.env.NEXT_PUBLIC_PLAYAOS_ORG_SLUG;
  const authBaseUrl = process.env.NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL;

  if (!clientId || !slug) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6 py-16 text-court">
        <div className="w-full max-w-md rounded-2xl border border-court/10 bg-white p-8 shadow-xl shadow-court/10">
          <p className="text-sm">Sign-in is not configured. Missing PLAYAOS env vars.</p>
        </div>
      </main>
    );
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const callbackUrl = `${origin}/auth/callback`;

  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-16 text-court">
      <div className="w-full max-w-md rounded-2xl border border-court/10 bg-white p-8 shadow-xl shadow-court/10 sm:p-10">
        <div className="flex flex-col items-center gap-2 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">BRC admin sign-in</h1>
          <p className="text-sm text-court/70">
            Authentication is delegated to PlayaOS. Use your BRC admin account.
          </p>
        </div>
        <div className="mt-8 flex flex-col gap-3">
          <PlayaOSLogin
            slug={slug}
            clientId={clientId}
            returnTo={callbackUrl}
            authBaseUrl={authBaseUrl}
            className="inline-flex w-full items-center justify-center rounded-md bg-court px-5 py-2.5 text-sm font-medium text-cream transition hover:bg-court/90 focus:outline-none focus:ring-2 focus:ring-court/40 focus:ring-offset-2"
          >
            Sign in with PlayaOS
          </PlayaOSLogin>
          <p className="text-center text-xs text-court/50">
            You&apos;ll be redirected to <span className="font-medium">auth.playaos.app</span> to complete sign-in.
          </p>
        </div>
      </div>
    </main>
  );
}

export default function SignInPage() {
  return (
    <Suspense>
      <SignInInner />
    </Suspense>
  );
}
