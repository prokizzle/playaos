"use client";

import { useEffect, useState } from "react";

import { useParams } from "next/navigation";

import { sanitizeSessionRelativePath } from "@/lib/session-relative-path";
import { parseStoredLoginParams, STORED_LOGIN_PARAMS_STORAGE_KEY } from "@/lib/stored-login-params";

import { type CompleteLoginResult, completeLogin } from "../actions";

const STORAGE_KEY = STORED_LOGIN_PARAMS_STORAGE_KEY;
const STORAGE_LOCK_NAME = `${STORAGE_KEY}:consume`;

function clearStoredLoginParams(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // sessionStorage unavailable (privacy mode / policy)
  }
}

function readStoredParams() {
  if (typeof window === "undefined") return null;
  try {
    return parseStoredLoginParams(window.sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function slugFromPathname(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const m = window.location.pathname.match(/^\/c\/([^/]+)(?=\/|$)/);
  return m?.[1];
}

function mapCompleteLoginError(code: string): string {
  switch (code) {
    case "missing_params":
    case "invalid_return_to":
      return "Sign-in could not be completed because of a configuration issue. Please try again or contact support.";
    case "not_signed_in":
      return "You must be signed in to complete this action. Please sign in and try again.";
    case "invalid_redirect_uri":
      return "Sign-in could not be completed because of a configuration issue. Please try again or contact support.";
    case "sign_in_failed":
      return "Sign-in failed. Please try again or contact support.";
    default:
      return "Sign-in could not be completed. Please try again.";
  }
}

export default function CompleteLoginPage() {
  const [error, setError] = useState<string | null>(null);
  const routeParams = useParams<{ slug?: string | string[] }>();
  const slugFromRoute =
    typeof routeParams?.slug === "string"
      ? routeParams.slug
      : Array.isArray(routeParams?.slug)
        ? routeParams.slug[0]
        : undefined;

  useEffect(() => {
    const ac = new AbortController();
    const { signal } = ac;

    async function consumeStoredLogin(sig: AbortSignal): Promise<void> {
      const params = readStoredParams();
      const effectiveSlug = slugFromRoute ?? slugFromPathname();

      if (!params) {
        if (!sig.aborted) {
          // Avoid the storage-disabled infinite redirect: LoginCard would
          // immediately bounce a signed-in user back here, looping forever.
          // Send to the auth-app root instead — a stable landing surface.
          window.location.href = "/";
        }
        return;
      }

      if (effectiveSlug && params.slug !== effectiveSlug) {
        if (!sig.aborted) {
          clearStoredLoginParams();
          // Avoid the storage-disabled infinite redirect: LoginCard would
          // immediately bounce a signed-in user back here, looping forever.
          // Send to the auth-app root instead — a stable landing surface.
          window.location.href = "/";
        }
        return;
      }

      if (params.mode === "session" || !params.returnTo) {
        // No valid returnTo must not fall back to /c/{slug}/login: LoginCard redirects
        // signed-in users here, which would restore sessionStorage and loop forever.
        const next = sanitizeSessionRelativePath(params.returnTo) ?? "/";
        // Cross-host bounce: session-mode users originated on `{slug}.{BASE_DOMAIN}`
        // (their portal) and need to return there. Constructing the URL from
        // `params.slug` + `NEXT_PUBLIC_BASE_DOMAIN` keeps the trust boundary tight
        // — no user-supplied host is used. Port is stripped so `localhost:3200`
        // doesn't produce a broken `https://camp.localhost:3200`.
        const baseDomainNoPort = (process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app").split(":")[0];
        const target = `https://${params.slug}.${baseDomainNoPort}${next}`;
        if (!sig.aborted) {
          clearStoredLoginParams();
          window.location.href = target;
        }
        return;
      }

      try {
        const result: CompleteLoginResult = await completeLogin({
          slug: params.slug,
          returnTo: params.returnTo,
          state: params.state,
          codeChallenge: params.codeChallenge,
          clientId: params.clientId,
        });
        if (sig.aborted) return;

        clearStoredLoginParams();

        if (result.ok) {
          window.location.href = result.redirectTo;
        } else {
          setError(mapCompleteLoginError(result.error));
        }
      } catch (err: unknown) {
        if (sig.aborted) return;

        clearStoredLoginParams();

        // biome-ignore lint/suspicious/noConsole: auth-app bundle has no logger; console supports ops diagnosis
        console.error("[auth-app]", "complete-login handoff failed", err);
        setError("Sign-in could not be completed. Please try again.");
      }
    }

    void (async () => {
      if (typeof navigator !== "undefined" && navigator.locks) {
        try {
          await navigator.locks.request(STORAGE_LOCK_NAME, { signal }, async () => consumeStoredLogin(signal));
        } catch {
          // lock aborted (Strict Mode teardown) or unavailable
        }
      } else {
        await consumeStoredLogin(signal);
      }
    })();

    return () => ac.abort();
  }, [slugFromRoute]);

  if (error) {
    return (
      <main className="mx-auto mt-12 max-w-md px-4 text-center">
        <h1 className="font-bold text-error text-xl">Sign-in failed</h1>
        <p className="mt-2 text-base-content/70 text-sm">{error}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto mt-12 max-w-md px-4 text-center">
      <span className="loading loading-spinner loading-lg" />
      <p className="mt-4 text-base-content/70 text-sm">Completing sign-in…</p>
    </main>
  );
}
