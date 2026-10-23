import { NextResponse, type NextRequest } from "next/server";
import {
  getRawSession,
  setSessionCookie,
  clearSessionCookie,
  refreshSession,
  type SessionPayload,
} from "@/lib/playaos/session";
import { resolveMemberClaims, isBrcMember, isIdentityUnavailable } from "@/lib/playaos/verify";
import { safeNext } from "@/lib/playaos/redirect-safe";

export async function GET(req: NextRequest) {
  const next = safeNext(req.nextUrl.searchParams.get("next"));

  const session = await getRawSession();
  if (!session?.refreshToken) {
    return signInRedirect(req, next);
  }

  let refreshed: SessionPayload | null;
  try {
    refreshed = await refreshSession(session.refreshToken);
  } catch (error) {
    if (isIdentityUnavailable(error)) return unavailable(error.retryAfter);
    throw error;
  }
  if (!refreshed) {
    await clearSessionCookie();
    return signInRedirect(req, next);
  }

  // Verify the refreshed access token before trusting it — mirror middleware so a
  // compromised refresh token can't inject a token for a non-member / other org.
  // Member-level gate (broadest); per-route admin enforcement lives in middleware.
  try {
    const claims = await resolveMemberClaims(refreshed.accessToken);
    if (!isBrcMember(claims)) {
      await clearSessionCookie();
      return signInRedirect(req, next);
    }
  } catch (error) {
    if (isIdentityUnavailable(error)) {
      // Rotation already happened upstream. Keep the new refresh token for retry.
      await setSessionCookie(refreshed);
      return unavailable(error.retryAfter);
    }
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

function unavailable(retryAfter: number) {
  return new NextResponse("Camp identity is temporarily unavailable. Please retry.", {
    status: 503,
    headers: { "Cache-Control": "no-store", "Retry-After": String(retryAfter) },
  });
}
