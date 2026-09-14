"use client";

import { useEffect, useState } from "react";

import { useParams } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import { campHostUrl } from "@/lib/host-url";
import { bumpLoopCounter, clearLoopCounter, LOOP_MAX, LOOP_WINDOW_MS } from "@/lib/loop-counter";
import { sanitizeSessionRelativePath } from "@/lib/session-relative-path";
import {
  clearStoredLoginParams,
  readStoredLoginParams,
  STORED_LOGIN_PARAMS_STORAGE_KEY,
  type StoredLoginParams,
} from "@/lib/stored-login-params";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

import { type CompleteLoginResult, completeLogin } from "../actions";
import { resolveCampBounceUrl } from "../resolve-bounce";

const STORAGE_LOCK_NAME = `${STORED_LOGIN_PARAMS_STORAGE_KEY}:consume`;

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

function authRedirectLoopLogMessage(args: {
  baseDomain: string;
  bounceCount: number;
  target: string;
  windowMs: number;
}) {
  return (
    `portal is not recognizing the Supabase Auth session after ${args.bounceCount} redirects ` +
    `within ${args.windowMs}ms (target=${args.target}, baseDomain=${args.baseDomain}).`
  );
}

function isAuthRedirectLoop(bounceCount: number): boolean {
  return bounceCount > LOOP_MAX;
}

function readLoginParamsFromUrl(slug: string, searchParams: URLSearchParams): StoredLoginParams | null {
  const returnTo = searchParams.get("return_to");
  const state = searchParams.get("state");
  const codeChallenge = searchParams.get("code_challenge");
  const mode = searchParams.get("mode") === "exchange" ? "exchange" : "session";
  const clientId = searchParams.get("client_id");
  if (!returnTo && !state && !codeChallenge && mode === "session" && !clientId) return null;
  if (mode === "exchange" && (!state || !codeChallenge || !clientId)) return null;
  return {
    slug,
    mode,
    returnTo,
    state,
    codeChallenge,
    clientId,
  };
}

export default function CompleteLoginPage() {
  const [error, setError] = useState<string | null>(null);
  const [loopDetected, setLoopDetected] = useState(false);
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
      const effectiveSlug = slugFromRoute ?? slugFromPathname();
      const params =
        readStoredLoginParams() ??
        (effectiveSlug && typeof window !== "undefined"
          ? readLoginParamsFromUrl(effectiveSlug, new URLSearchParams(window.location.search))
          : null);

      if (!params) {
        if (!sig.aborted) {
          // Avoid the storage-disabled infinite redirect: LoginCard would
          // immediately bounce a signed-in user back here, looping forever.
          // Send to the auth-app root instead — a stable landing surface.
          window.location.href = "/";
        }
        return;
      }

      // Stored params from the neutral platform flow have `slug: null` and
      // should be consumed by the neutral `/login/complete` page, not this one.
      // NOTE: do NOT clear storage before the cross-redirect — the destination
      // page is the consumer; clearing here destroys the params it needs.
      if (params.slug === null) {
        if (!sig.aborted) {
          window.location.href = "/login/complete";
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
        const sanitized = sanitizeSessionRelativePath(params.returnTo);
        if (params.returnTo && !sanitized) {
          // biome-ignore lint/suspicious/noConsole: client-side observability
          console.warn("[auth-app]", "rejected unsafe returnTo:", params.returnTo);
        }
        const next = sanitized ?? "/";
        // Cross-host bounce stays on `{slug}.{BASE_DOMAIN}` — cookies are
        // Domain=.{BASE_DOMAIN}; a custom host would drop the session (ADR-090).
        let target: string | null = null;
        try {
          target = (await resolveCampBounceUrl(params.slug, next)) ?? campHostUrl(params.slug, next);
        } catch (err) {
          // biome-ignore lint/suspicious/noConsole: client-side observability
          console.warn("[auth-app]", "resolveCampBounceUrl failed; falling back to camp host", err);
          target = campHostUrl(params.slug, next);
        }
        if (target === null) {
          if (!sig.aborted) {
            clearStoredLoginParams();
            // biome-ignore lint/suspicious/noConsole: client-side observability
            console.error("[auth-app]", "Invalid NEXT_PUBLIC_BASE_DOMAIN; refusing cross-host redirect");
            setError("Sign-in could not be completed because of a configuration issue. Please contact support.");
          }
          return;
        }

        // Bump the per-slug bounce counter. If we've redirected to the same
        // portal more than the loop threshold within LOOP_WINDOW_MS, the portal
        // isn't seeing the Supabase session — short-circuit to an error UI so
        // the user can sign out instead of looping indefinitely.
        const bounceCount = bumpLoopCounter(params.slug);
        if (isAuthRedirectLoop(bounceCount)) {
          if (!sig.aborted) {
            clearStoredLoginParams();
            // biome-ignore lint/suspicious/noConsole: ops signal — Vercel runtime logs surface this
            console.error(
              "[auth-app]",
              "[loop-detected]",
              authRedirectLoopLogMessage({
                baseDomain: process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app",
                bounceCount,
                target,
                windowMs: LOOP_WINDOW_MS,
              }),
            );
            setLoopDetected(true);
          }
          return;
        }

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
        } catch (err) {
          if (signal.aborted) return;
          // Lock acquisition failed for a non-abort reason (browser bugs,
          // lock-API quirks). Fall back to running consumeStoredLogin without
          // the lock so the user isn't stuck on a spinner.
          // biome-ignore lint/suspicious/noConsole: client-side observability
          console.warn("[auth-app]", "navigator.locks failed; running consume without lock", err);
          try {
            await consumeStoredLogin(signal);
          } catch (consumeErr) {
            if (!signal.aborted) {
              setError(mapCompleteLoginError("sign_in_failed"));
            }
            // biome-ignore lint/suspicious/noConsole: client-side observability
            console.error("[auth-app]", "consumeStoredLogin failed after lock fallback", consumeErr);
          }
        }
      } else {
        await consumeStoredLogin(signal);
      }
    })();

    return () => ac.abort();
  }, [slugFromRoute]);

  if (loopDetected) {
    return (
      <main className="mx-auto mt-12 max-w-md px-4 text-center">
        <h1 className="font-bold text-error text-xl">Sign-in loop detected</h1>
        <p className="mt-3 text-base-content/80 text-sm">
          You're signed in here, but your camp portal isn't recognizing the session — so it keeps sending you back to
          sign in. This is almost always a Supabase Auth cookie or domain configuration issue between the auth app and
          the camp portal.
        </p>
        <p className="mt-3 text-base-content/70 text-sm">Sign out and try again, or contact support.</p>
        <div className="mt-6">
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              clearLoopCounter();
              // biome-ignore lint/suspicious/noConsole: explicit user action; useful in ops logs
              console.info("[auth-app]", "[loop-detected]", "user signed out via loop-breaker UI");
              const supabase = createBrowserSupabaseClient();
              void supabase.auth.signOut().finally(() => {
                window.location.href = "/";
              });
            }}
          >
            Sign out
          </Button>
        </div>
      </main>
    );
  }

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
