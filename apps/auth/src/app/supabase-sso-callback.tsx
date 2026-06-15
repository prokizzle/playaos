"use client";

import { useEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import * as Sentry from "@sentry/nextjs";

import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

interface SupabaseSsoCallbackProps {
  completePath: string;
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

export function SupabaseSsoCallback({ completePath }: SupabaseSsoCallbackProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  // Strict Mode fires effects twice on the same instance (ref persists). The
  // PKCE code is single-use server-side: the first exchange consumes the flow
  // state, the second fails with "invalid flow state, no valid flow state
  // found". Guard so exchangeCodeForSession runs exactly once.
  const consumed = useRef(false);

  useEffect(() => {
    if (consumed.current) return;
    consumed.current = true;
    const supabase = createBrowserSupabaseClient();

    async function finishCallback() {
      Sentry.addBreadcrumb({ category: "auth", level: "info", message: "sso-callback: exchanging code for session" });
      const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(window.location.href);
      if (exchangeError) {
        Sentry.captureException(exchangeError, { tags: { area: "auth", flow: "sso-callback" } });
        setError(exchangeError.message);
        return;
      }
      Sentry.addBreadcrumb({ category: "auth", level: "info", message: "sso-callback: exchange succeeded" });
      router.replace(appendHandoffParams(completePath));
    }

    void finishCallback();
  }, [completePath, router]);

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
      <p className="mt-4 text-base-content/70 text-sm">Completing sign-in...</p>
    </main>
  );
}
