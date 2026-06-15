"use client";

import { useEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import * as Sentry from "@sentry/nextjs";

import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

interface SupabaseSsoCallbackProps {
  completePath: string;
}

type ExchangeCodeForSessionResult = Awaited<
  ReturnType<ReturnType<typeof createBrowserSupabaseClient>["auth"]["exchangeCodeForSession"]>
>;

// Cache only the error. The full result carries session/user data (access /
// refresh tokens) the component never reads, so keeping it out of the
// document-scoped cache limits token exposure and time-in-memory.
type SsoExchangeOutcome = { error: ExchangeCodeForSessionResult["error"] };

interface SsoExchangeCache {
  inflight: Map<string, Promise<SsoExchangeOutcome>>;
  settled: Map<string, SsoExchangeOutcome>;
}

interface WindowWithSsoExchangeCache extends Window {
  __playaosSsoExchangeCache?: SsoExchangeCache;
}

const HANDOFF_SEARCH_PARAMS = ["return_to", "state", "code_challenge", "mode", "client_id"];

function appendHandoffParams(completePath: string): string {
  const source = new URLSearchParams(window.location.search);
  const next = new URLSearchParams();
  for (const key of HANDOFF_SEARCH_PARAMS) {
    const value = source.get(key);
    if (value) next.set(key, value);
  }
  const queryString = next.toString();
  return queryString ? `${completePath}?${queryString}` : completePath;
}

function getExchangeCache(): SsoExchangeCache {
  const win = window as WindowWithSsoExchangeCache;
  win.__playaosSsoExchangeCache ??= {
    inflight: new Map(),
    settled: new Map(),
  };
  return win.__playaosSsoExchangeCache;
}

function hasCode(callbackUrl: string): boolean {
  try {
    const code = new URL(callbackUrl).searchParams.get("code");
    return !!code;
  } catch {
    return false;
  }
}

function getExchangeCacheKey(callbackUrl: string): string {
  try {
    // Truthy check, not ?? — an empty code= yields "" which would collide
    // across callbacks, so fall back to the full URL in that case too.
    return new URL(callbackUrl).searchParams.get("code") || callbackUrl;
  } catch {
    return callbackUrl;
  }
}

function exchangeCodeForSessionOnce(callbackUrl: string): Promise<SsoExchangeOutcome> {
  const cache = getExchangeCache();
  const cacheKey = getExchangeCacheKey(callbackUrl);
  const settled = cache.settled.get(cacheKey);
  if (settled) return Promise.resolve(settled);

  const inflight = cache.inflight.get(cacheKey);
  if (inflight) return inflight;

  const supabase = createBrowserSupabaseClient();
  Sentry.addBreadcrumb({ category: "auth", level: "info", message: "sso-callback: exchanging code for session" });
  const request = supabase.auth.exchangeCodeForSession(callbackUrl).then((result): SsoExchangeOutcome => {
    const outcome: SsoExchangeOutcome = { error: result.error };
    // Only cache successful exchanges. Caching an error would make a remount
    // return the stale error instead of retrying — fatal for a transient
    // network failure. A genuinely consumed single-use code just fails the
    // exchange again harmlessly (and the post-error getSession fallback in the
    // component recovers the established session).
    if (!result.error) cache.settled.set(cacheKey, outcome);
    return outcome;
  });
  cache.inflight.set(cacheKey, request);

  return request.finally(() => {
    cache.inflight.delete(cacheKey);
  });
}

// A flow-state error means the server has no PKCE flow_state for this code: the
// link expired (~5 min), was already consumed, or the code_verifier never
// arrived (different browser/device, cleared/blocked cookies). The single-use
// code is dead — reloading to re-exchange it can never succeed, so this is a
// terminal, expected condition, not an exception to capture. Prefer the typed
// code/status; fall back to the message for errors that lack them.
function isFlowStateError(error: { code?: string; status?: number; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "flow_state_not_found" || error.code === "flow_state_expired") return true;
  if (error.status === 404) return true;
  return /flow state/i.test(error.message ?? "");
}

export function SupabaseSsoCallback({ completePath }: SupabaseSsoCallbackProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  // Strict Mode re-runs effects on the same instance, and App Router/hydration
  // can remount the callback page as a fresh instance. The PKCE code is
  // single-use server-side, so any second exchange attempt fails with
  // "invalid flow state, no valid flow state found". Guard duplicate effects on
  // the same instance with a ref, then share the in-flight/settled exchange
  // result across remounts for this document.
  const consumed = useRef(false);

  useEffect(() => {
    if (consumed.current) return;
    consumed.current = true;
    const callbackUrl = window.location.href;

    // Remove the single-use ?code= from the URL so a reload / bfcache restore /
    // back-navigation cannot re-trigger an exchange of an already-consumed code.
    function stripCodeFromUrl() {
      try {
        const url = new URL(window.location.href);
        if (!url.searchParams.has("code")) return;
        url.searchParams.delete("code");
        // Pass null (not window.history.state) — Next/router state can be
        // non-structured-cloneable and throw DataCloneError here (see
        // packages/react/src/usePlayaOSAuth.ts).
        window.history.replaceState(null, "", url.toString());
      } catch {
        // history API unavailable — nothing to clean up.
      }
    }

    function completeFlow() {
      // appendHandoffParams reads HANDOFF_SEARCH_PARAMS (none of which is
      // "code") and stripCodeFromUrl only removes "code", so call order doesn't
      // affect correctness. We still capture destination first as a defensive
      // convention.
      const destination = appendHandoffParams(completePath);
      stripCodeFromUrl();
      router.replace(destination);
    }

    async function finishCallback() {
      // The PKCE code is single-use server-side. If a previous page load (full
      // reload / bfcache restore) already exchanged it, the session is in
      // storage and re-exchanging fails with "invalid flow state, no valid flow
      // state found". Short-circuit when a session already exists so the callback
      // is idempotent across reloads; the document-scoped exchange cache below
      // covers same-document Strict Mode re-runs and App Router remounts.
      const supabase = createBrowserSupabaseClient();
      const { data: existing, error: existingError } = await supabase.auth.getSession();
      if (existingError) {
        Sentry.addBreadcrumb({
          category: "auth",
          level: "warning",
          message: "sso-callback: getSession failed before exchange",
          data: { error: existingError.message },
        });
      }
      if (existing.session) {
        Sentry.addBreadcrumb({
          category: "auth",
          level: "info",
          message: "sso-callback: session already present, skipping exchange",
        });
        completeFlow();
        return;
      }

      // No ?code= to exchange (e.g. a reload after a failed exchange stripped it,
      // or a direct visit). With no session found above, the link can't complete.
      // Show the terminal error without attempting a doomed exchange — exchanging
      // an empty code would error and, not being a flow-state error, would hit
      // captureException on every reload.
      if (!hasCode(callbackUrl)) {
        Sentry.addBreadcrumb({
          category: "auth",
          level: "warning",
          message: "sso-callback: no code present and no session — nothing to exchange",
        });
        setError("Your sign-in link is no longer valid. Please try signing in again.");
        return;
      }

      // Dedup the actual exchange so the single-use code is exchanged exactly
      // once across remounts within this document.
      const { error: exchangeError } = await exchangeCodeForSessionOnce(callbackUrl);
      if (exchangeError) {
        // A benign re-entry can race with another load that already consumed the
        // code; if a session exists despite the error, treat it as success.
        const { data: afterError, error: afterSessionError } = await supabase.auth.getSession();
        if (afterSessionError) {
          Sentry.addBreadcrumb({
            category: "auth",
            level: "warning",
            message: "sso-callback: getSession failed after exchange error",
            data: { error: afterSessionError.message },
          });
        }
        if (afterError.session) {
          Sentry.addBreadcrumb({
            category: "auth",
            level: "info",
            message: "sso-callback: exchange errored but session present, continuing",
          });
          completeFlow();
          return;
        }
        if (isFlowStateError(exchangeError)) {
          // Terminal: the single-use code is dead. Strip ?code= so a reload /
          // back / bfcache restore cannot re-run a doomed exchange and emit a
          // duplicate error every time. This is expected user/environment error
          // (stale or expired link, different browser, blocked cookies), so warn
          // rather than capturing it as an exception.
          Sentry.addBreadcrumb({
            category: "auth",
            level: "warning",
            message: "sso-callback: flow state invalid or expired — sign-in link no longer valid",
            data: { code: exchangeError.code, status: exchangeError.status },
          });
          stripCodeFromUrl();
          setError("Your sign-in link is no longer valid. Please try signing in again.");
          return;
        }
        // Unexpected/transient failure (e.g. network): the code may still be
        // live, so leave it in the URL to allow a reload retry, and capture it.
        Sentry.captureException(exchangeError, { tags: { area: "auth", flow: "sso-callback" } });
        setError(exchangeError.message);
        return;
      }
      Sentry.addBreadcrumb({ category: "auth", level: "info", message: "sso-callback: exchange succeeded" });
      completeFlow();
    }

    void finishCallback();
  }, [completePath, router]);

  if (error) {
    // completePath is ".../login/complete"; the sign-in start is its parent.
    // Forward the same allowlisted handoff params (return_to, mode, client_id,
    // …) the success path forwards, so restarting keeps the post-login
    // destination and flow context. appendHandoffParams never copies ?code=.
    const loginPath = appendHandoffParams(completePath.replace(/\/complete$/, ""));
    return (
      <main className="mx-auto mt-12 max-w-md px-4 text-center">
        <h1 className="font-bold text-error text-xl">Sign-in failed</h1>
        <p className="mt-2 text-base-content/70 text-sm">{error}</p>
        <a className="btn btn-primary btn-sm mt-4" href={loginPath}>
          Try signing in again
        </a>
      </main>
    );
  }

  return (
    <main className="mx-auto mt-12 max-w-md px-4 text-center">
      <span className="loading loading-spinner loading-lg" />
      <p className="mt-4 text-base-content/70 text-sm">Completing sign-in...</p>
    </main>
  );
}
