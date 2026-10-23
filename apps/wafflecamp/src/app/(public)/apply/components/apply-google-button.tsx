"use client";

import { useState } from "react";

import { siGoogle } from "simple-icons";

import { SimpleIcon } from "@/components/simple-icon";
import { getAuthCallbackUrl } from "@/lib/contracts/login-redirect";
import { logError } from "@/lib/errors/logger";
import type { PlayaosBackend } from "@/lib/playaos/flag";
import { createClient } from "@/lib/supabase/client";

/**
 * "Continue with Google" for the apply funnel.
 *
 * OAuth is a single-session flow (no email round-trip), so it sidesteps the magic-link
 * cross-device / PKCE failures that block sign-ins. A brand-new Google user resolves to an
 * applicant and lands on /apply/status → /apply (see resolveAuthDestination), continuing the
 * application without needing an email link.
 *
 * Under `PLAYAOS_BACKEND=playaos` (server-resolved `backend`) sign-in goes
 * through the PlayaOS OAuth hand-off instead, returning to /apply (ADR-102).
 */
export function ApplyGoogleButton({ backend = "legacy" }: { backend?: PlayaosBackend }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (backend === "playaos") {
    return (
      <a
        href={`/auth/playaos/start?next=${encodeURIComponent("/apply")}`}
        className="btn w-full gap-2 border border-base-300 bg-base-100 shadow-sm hover:bg-base-200"
      >
        Continue with PlayaOS
      </a>
    );
  }

  async function handleClick() {
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const origin = process.env.NEXT_PUBLIC_APP_URL ?? window.location.origin;
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: getAuthCallbackUrl(origin) },
      });
      if (oauthError) {
        logError(oauthError, { action: "applyGoogleSignIn" });
        setError(oauthError.message);
        setLoading(false);
      }
      // On success the browser navigates to Google — keep the spinner until then.
    } catch (err) {
      logError(err, { action: "applyGoogleSignIn" });
      setError(err instanceof Error ? err.message : "Couldn't start Google sign-in. Please try again.");
      setLoading(false);
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        className="btn w-full gap-2 border border-base-300 bg-base-100 shadow-sm hover:bg-base-200"
        onClick={handleClick}
        disabled={loading}
      >
        {loading ? (
          <span className="loading loading-spinner loading-sm" />
        ) : (
          <SimpleIcon icon={siGoogle} className="size-4" />
        )}
        Continue with Google
      </button>
      {error ? (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}
