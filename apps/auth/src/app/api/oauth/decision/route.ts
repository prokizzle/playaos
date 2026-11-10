import { NextResponse } from "next/server";

import { getGlobalAccountById } from "@playa-os/db";
import { applySessionNoStore, createSupabaseCacheHeaders } from "@playa-os/shared/supabase-cache-headers";

import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Completes an OAuth 2.1 consent decision (PLA-961 / ADR-055).
 *
 * Posted from `/oauth/consent`. Calls Supabase's `approveAuthorization` /
 * `denyAuthorization` with the signed-in user's session, then redirects (303)
 * to the returned `redirect_url` — back to the OAuth client with the
 * authorization code (approve) or an error (deny).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json({ error: "invalid_form_body" }, { status: 400 });
  }
  const decision = formData.get("decision");
  const authorizationIdRaw = formData.get("authorization_id");
  const authorizationId = typeof authorizationIdRaw === "string" ? authorizationIdRaw.trim() : "";

  if (authorizationId.length === 0) {
    return NextResponse.json({ error: "missing_authorization_id" }, { status: 400 });
  }

  // Every response past this point depends on the signed-in session (playa-0i3qp.11.92).
  const cacheHeaders = createSupabaseCacheHeaders();
  const sessionResponse = (response: NextResponse) => applySessionNoStore(cacheHeaders.applyTo(response));
  const supabase = await createServerSupabaseClient({ cacheHeaders });
  // A consent decision is bound to the signed-in user's session. If it expired
  // between rendering /oauth/consent and this POST, send the browser back
  // through login (returning to consent) rather than a dead-end JSON 401.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    const returnTo = `/oauth/consent?authorization_id=${authorizationId}`;
    return sessionResponse(
      NextResponse.redirect(new URL(`/login?return_to=${encodeURIComponent(returnTo)}`, request.url), 303),
    );
  }

  // Re-check at POST time: the consent form may have been open across Apple revocation.
  const account = await getGlobalAccountById(user.id);
  if (account?.status !== "active") {
    const returnTo = `/oauth/consent?authorization_id=${authorizationId}`;
    return sessionResponse(
      NextResponse.redirect(new URL(`/login?return_to=${encodeURIComponent(returnTo)}`, request.url), 303),
    );
  }

  if (decision !== "approve" && decision !== "deny") {
    return sessionResponse(NextResponse.json({ error: "invalid_decision" }, { status: 400 }));
  }

  const { data, error } =
    decision === "approve"
      ? await supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true });

  if (error || !data?.redirect_url) {
    return sessionResponse(NextResponse.json({ error: error?.message ?? "consent_failed" }, { status: 400 }));
  }

  // 303 so the browser issues a GET to the client callback after the POST.
  // The Location carries the OAuth authorization code — never cache it.
  return sessionResponse(NextResponse.redirect(data.redirect_url, 303));
}
