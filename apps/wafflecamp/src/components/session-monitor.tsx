"use client";

import { useEffect, useRef } from "react";

import { usePathname, useRouter } from "next/navigation";

import type { PlayaosBackend } from "@/lib/playaos/flag";
import { createClient } from "@/lib/supabase/client";

/**
 * Monitors the Supabase auth session and redirects to login when the session
 * expires. This prevents the "unexpected response from server" error that
 * occurs when a user's session expires while they're still on a protected page
 * and they try to perform a server action.
 *
 * Mounted once in the portal layout — renders nothing.
 *
 * Under `PLAYAOS_BACKEND=playaos` (server-resolved `backend`) there is no legacy
 * Supabase session to watch: the session is the sealed PlayaOS cookie, refreshed
 * by the proxy. The legacy client is never created, so stale `sb-*` cookies
 * cannot fire SIGNED_OUT and bounce a PlayaOS user to /login. The
 * server-action safety net below is backend-agnostic and stays on.
 */
export function SessionMonitor({ backend = "legacy" }: { backend?: PlayaosBackend }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  useEffect(() => {
    function handleAuthEvent(event: string): void {
      if (event === "SIGNED_OUT") {
        // Skip if an intentional sign-out is already navigating to /login
        // (UserMenu and SignOutButton do window.location.href = "/login")
        if (window.location.pathname === "/login") return;

        const redirect = encodeURIComponent(pathnameRef.current);
        router.replace(`/login?redirect=${redirect}`);
      }
    }

    const subscription =
      backend === "playaos" ? null : createClient().auth.onAuthStateChange(handleAuthEvent).data.subscription;

    // Catch the Next.js server-action "unexpected response" error that fires
    // when a server action is invoked during the token-refresh retry window
    // (session expired but SIGNED_OUT hasn't fired yet). Redirect to login
    // immediately instead of leaving the user on a broken page.
    //
    // Note: we intentionally do NOT add an async supabase.auth.getSession()
    // check here — this handler covers the narrow race window where the session
    // has expired but SIGNED_OUT hasn't fired yet. An async auth check would
    // let the error surface to the user while waiting. The onAuthStateChange
    // listener above is the primary redirect path; this is a safety net.
    const handleUnhandledRejection = (event: PromiseRejectionEvent): void => {
      if (
        event.reason instanceof Error &&
        event.reason.message === "An unexpected response was received from the server."
      ) {
        event.preventDefault();
        if (window.location.pathname === "/login") return;
        const redirect = encodeURIComponent(pathnameRef.current);
        router.replace(`/login?redirect=${redirect}`);
      }
    };

    window.addEventListener("unhandledrejection", handleUnhandledRejection);

    return () => {
      subscription?.unsubscribe();
      window.removeEventListener("unhandledrejection", handleUnhandledRejection);
    };
  }, [router, backend]);

  return null;
}
