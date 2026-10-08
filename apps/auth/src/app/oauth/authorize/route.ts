import { NextResponse } from "next/server";

import { supabaseAuthUrl } from "@/lib/oauth-facade";

/**
 * OAuth 2.1 authorization endpoint (ADR-102 amendment). Redirects to the
 * Supabase OAuth server with the query string unchanged; Supabase validates
 * the client, redirect URI and PKCE parameters and hands off to
 * `/oauth/consent`.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return NextResponse.redirect(supabaseAuthUrl("/oauth/authorize", new URL(request.url).search), 302);
}
