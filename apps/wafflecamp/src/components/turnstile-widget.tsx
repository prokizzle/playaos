"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

import Script from "next/script";

/**
 * Cloudflare Turnstile widget. Renders only when NEXT_PUBLIC_TURNSTILE_SITE_KEY
 * is set so local development without a Turnstile account still works
 * (server-side, the action passes `captchaToken: undefined` which Supabase
 * treats as no-captcha when [auth.captcha].enabled is false).
 *
 * Why Turnstile (vs hCaptcha):
 * - Native Supabase support, same API surface
 * - Often invisible to users (no checkbox)
 * - Free, no per-domain limits
 * - First-party Cloudflare integration matches our deploy target
 */
interface TurnstileWidgetProps {
  /** Called when the user solves the challenge (or it auto-solves invisibly). */
  onVerify: (token: string) => void;
  /** Called when the token expires; consumers should clear their stored token. */
  onExpire?: () => void;
  /** Visual size; "flexible" matches Cloudflare's recommended default. */
  size?: "flexible" | "normal" | "compact" | "invisible";
  /** Override the site key (mostly for tests). Defaults to env. */
  siteKey?: string;
}

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: Record<string, unknown>) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

export const TurnstileWidget = ({ onVerify, onExpire, size = "flexible", siteKey }: TurnstileWidgetProps) => {
  const containerId = useId();
  const widgetIdRef = useRef<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  // Each instance owns its own `sdkReady` flag (toggled by the per-instance
  // `Script onLoad`), so multiple TurnstileWidgets on a page can coexist —
  // none stomps on a shared global the way `window.onTurnstileLoad` did.
  const [sdkReady, setSdkReady] = useState(typeof window !== "undefined" && Boolean(window.turnstile));
  const resolvedKey = siteKey ?? process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

  const handleScriptReady = useCallback(() => setSdkReady(true), []);

  useEffect(() => {
    if (!resolvedKey || !containerRef.current || !sdkReady || !window.turnstile) return;

    // Re-rendering during dev-mode HMR can produce duplicate widgets;
    // remove the prior one first.
    if (widgetIdRef.current) {
      window.turnstile.remove(widgetIdRef.current);
      widgetIdRef.current = null;
    }
    widgetIdRef.current = window.turnstile.render(containerRef.current, {
      sitekey: resolvedKey,
      size,
      callback: onVerify,
      "expired-callback": onExpire,
      "error-callback": onExpire,
    });

    return () => {
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [resolvedKey, size, onVerify, onExpire, sdkReady]);

  if (!resolvedKey) {
    // Local dev / preview without a Turnstile account: render nothing. The
    // server-side captcha check is also off in that environment.
    return null;
  }

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={handleScriptReady}
        onLoad={handleScriptReady}
      />
      <div ref={containerRef} id={`turnstile-${containerId}`} />
    </>
  );
};
