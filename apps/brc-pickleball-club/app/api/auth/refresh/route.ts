// app/api/auth/refresh/route.ts
// GET ?next=... — swaps the cookie's refreshToken for a fresh idToken via
// the IdP's /api/auth/v1/refresh endpoint with confidential client credentials.
// On failure: clear cookie and bounce to /sign-in.

import { NextResponse, type NextRequest } from "next/server";
import {
  getRawSession,
  setSessionCookie,
  clearSessionCookie,
  refreshSession,
} from "@/lib/playaos/session";
import { verifyIdToken, isBrcMember } from "@/lib/playaos/verify";
import { safeNext } from "@/lib/playaos/redirect-safe";

export async function GET(req: NextRequest) {
  const next = safeNext(req.nextUrl.searchParams.get("next"));

  const session = await getRawSession();
  if (!session?.refreshToken) {
    return signInRedirect(req, next);
  }

  const refreshed = await refreshSession(session.refreshToken);
  if (!refreshed) {
    await clearSessionCookie();
    return signInRedirect(req, next);
  }

  // Verify the refreshed idToken before trusting it — mirror middleware so a
  // compromised refresh token can't inject a token for a non-member / other org.
  // Member-level gate (broadest); per-route admin enforcement lives in middleware.
  try {
    const claims = await verifyIdToken(refreshed.idToken);
    if (!isBrcMember(claims)) {
      await clearSessionCookie();
      return signInRedirect(req, next);
    }
  } catch {
    await clearSessionCookie();
    return signInRedirect(req, next);
  }

  await setSessionCookie(refreshed);
  return NextResponse.redirect(new URL(next, req.url));
}

function signInRedirect(req: NextRequest, next: string) {
  const url = new URL("/sign-in", req.url);
  url.searchParams.set("return_to", next);
  return NextResponse.redirect(url);
}
