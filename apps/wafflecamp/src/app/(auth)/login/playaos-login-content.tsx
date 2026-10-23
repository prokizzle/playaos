"use client";

import { useEffect } from "react";

import Image from "next/image";
import { useSearchParams } from "next/navigation";

import {
  AUTH_REDIRECT_COOKIE_MAX_AGE,
  AUTH_REDIRECT_COOKIE_NAME,
  LOGIN_ERROR_ACCESS_DENIED,
  LOGIN_ERROR_AUTH_EXPIRED,
  LOGIN_ERROR_AUTH_FAILED,
  LOGIN_ERROR_AUTH_RESTART,
  LOGIN_ERROR_PARAM,
  REDIRECT_QUERY_PARAM,
} from "@/lib/contracts/login-redirect";

const ERROR_MESSAGES: Record<string, string> = {
  [LOGIN_ERROR_ACCESS_DENIED]: "Sign-in was cancelled. Approve access on PlayaOS to continue.",
  [LOGIN_ERROR_AUTH_RESTART]: "Your sign-in timed out or was started in another browser. Please sign in again.",
  [LOGIN_ERROR_AUTH_EXPIRED]: "Your sign-in expired. Please sign in again.",
  [LOGIN_ERROR_AUTH_FAILED]: "Sign-in failed. Please try again.",
};

interface PlayaosLoginContentProps {
  brandTitle: string;
}

/**
 * Login under `PLAYAOS_BACKEND=playaos` (ADR-102): one action that hands off to
 * PlayaOS. Passcodes, social providers and password recovery all live on
 * `auth.playaos.app`, so none of the legacy forms apply.
 */
export function PlayaosLoginContent({ brandTitle }: PlayaosLoginContentProps) {
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get(REDIRECT_QUERY_PARAM);
  const loginError = searchParams.get(LOGIN_ERROR_PARAM);
  const error = loginError ? (ERROR_MESSAGES[loginError] ?? ERROR_MESSAGES[LOGIN_ERROR_AUTH_FAILED]) : null;

  // Cross-app redirects (e.g. camp-list) ride the same cookie as the legacy login;
  // the PlayaOS callback validates it against the allowlist before following it.
  useEffect(() => {
    if (redirectParam) {
      // biome-ignore lint/suspicious/noDocumentCookie: storing cross-app auth redirect URL
      document.cookie = `${AUTH_REDIRECT_COOKIE_NAME}=${encodeURIComponent(redirectParam)}; path=/; max-age=${AUTH_REDIRECT_COOKIE_MAX_AGE}; SameSite=Lax`;
    }
  }, [redirectParam]);

  const startHref = redirectParam?.startsWith("/")
    ? `/auth/playaos/start?next=${encodeURIComponent(redirectParam)}`
    : "/auth/playaos/start";

  return (
    <div className="flex min-h-dvh items-center justify-center bg-amber-100 sm:p-4">
      <div className="w-full sm:max-w-md">
        <div className="card min-h-dvh rounded-none bg-base-300/50 sm:min-h-0 sm:rounded-2xl sm:shadow-xl">
          <div className="card-body gap-6">
            <div className="flex flex-col items-center gap-3 text-center">
              <Image src="/icon-512.webp" alt="Waffles & House logo" width={64} height={64} className="rounded-xl" />
              <h1 className="font-bold text-2xl tracking-tight">{brandTitle}</h1>
              <p className="text-base-content/60 text-sm">
                Sign in with your PlayaOS account. Use the code we email you; passwords from the old site were not
                carried over.
              </p>
            </div>

            {/* A plain link: start is a route handler that redirects off-site. */}
            <a href={startHref} className="btn btn-primary w-full">
              Sign in with PlayaOS
            </a>

            {error && (
              <div role="alert" className="alert alert-error">
                <span>{error}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
