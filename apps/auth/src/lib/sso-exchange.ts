import "server-only";

import { NextResponse } from "next/server";

import { applySessionNoStore, createSupabaseCacheHeaders } from "@playa-os/shared/supabase-cache-headers";
import * as Sentry from "@sentry/nextjs";

import { createServerSupabaseClient } from "@/lib/supabase/server";

// Allowlisted params forwarded to /complete (and back to /login on failure).
// Never includes ?code= — that single-use value dies with this request.
const HANDOFF_PARAMS = ["return_to", "state", "code_challenge", "mode", "client_id"] as const;

function withHandoff(target: URL, source: URLSearchParams): URL {
  for (const key of HANDOFF_PARAMS) {
    const value = source.get(key);
    if (value) target.searchParams.set(key, value);
  }
  return target;
}

/**
 * Server-side SSO callback. Runs `exchangeCodeForSession` in a Route Handler so
 * the PKCE code_verifier is read from the request cookies — the earliest, most
 * reliable point, before client hydration or Safari ITP can purge the cookie
 * (the client-side exchange lost the verifier every time; see PLAYAOS-AUTH-2..5).
 * On success the session cookies are set server-side and we redirect to
 * `/complete`; on failure we bounce back to `/login` with an error flag.
 */
export async function handleSsoCallback(request: Request, completePath: string, loginPath: string): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const completeUrl = withHandoff(new URL(completePath, url.origin), url.searchParams);
  const loginUrl = withHandoff(new URL(loginPath, url.origin), url.searchParams);

  // Every redirect here sets or depends on the session cookies, so none may sit in a shared cache.
  const cacheHeaders = createSupabaseCacheHeaders();
  const redirect = (target: URL) => applySessionNoStore(cacheHeaders.applyTo(NextResponse.redirect(target)));
  const supabase = await createServerSupabaseClient({ cacheHeaders });

  // Idempotent across reloads / back-navigation: if a prior load already
  // established the session, continue without re-exchanging the dead code.
  const { data: existing } = await supabase.auth.getUser();
  if (existing.user) return redirect(completeUrl);

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return redirect(completeUrl);
    // A concurrent load may have consumed the code first — treat an established
    // session as success rather than surfacing the race as an error.
    const { data: afterError } = await supabase.auth.getUser();
    if (afterError.user) return redirect(completeUrl);
    Sentry.captureException(error, { tags: { area: "auth", flow: "sso-callback" } });
  }

  loginUrl.searchParams.set("auth_error", "sso");
  return redirect(loginUrl);
}
