// Next.js proxy (the former middleware) guarding /member. No session sends the visitor to sign in; a
// session about to expire is refreshed here so the page reads a fresh token. The page checks who the
// member is, through the API.
import { type NextRequest, NextResponse } from "next/server";

import { readAuthConfig } from "@/lib/config";
import { expiresWithin, refreshTokens } from "@/lib/oauth";
import { safeReturnTo } from "@/lib/redirect-safe";
import { cookieOptions, readSession, sessionWrites } from "@/lib/session";

export const config = { matcher: ["/member", "/member/:path*"] };

const REFRESH_MARGIN_MS = 60_000;

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const auth = readAuthConfig();
  // Unconfigured sign-in: let the page explain which variables are missing.
  if (!auth.ok) return NextResponse.next();

  const existing = request.cookies.getAll();
  const session = await readSession(auth.config.sessionSecret, existing);
  if (!session) return redirectToSignIn(request);
  if (!expiresWithin(session, REFRESH_MARGIN_MS)) return NextResponse.next();
  if (!session.refreshToken) return redirectToSignIn(request);

  try {
    const tokens = await refreshTokens(auth.config, session.refreshToken);
    const writes = await sessionWrites(auth.config.sessionSecret, tokens, existing);
    // Forward the new cookies to the page in this same request, then set them on the browser.
    const forwarded = new Map(existing.map((cookie) => [cookie.name, cookie.value]));
    for (const cookie of writes) {
      if (cookie.maxAge === 0) forwarded.delete(cookie.name);
      else forwarded.set(cookie.name, cookie.value);
    }
    const headers = new Headers(request.headers);
    headers.set("cookie", [...forwarded].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("; "));
    const response = NextResponse.next({ request: { headers } });
    for (const cookie of writes)
      response.cookies.set(cookie.name, cookie.value, { ...cookieOptions, maxAge: cookie.maxAge });
    return response;
  } catch (error) {
    console.error("[camp-site] session refresh failed", error);
    return redirectToSignIn(request);
  }
}

function redirectToSignIn(request: NextRequest): NextResponse {
  const url = new URL("/sign-in", request.url);
  url.searchParams.set("return_to", safeReturnTo(request.nextUrl.pathname + request.nextUrl.search));
  return NextResponse.redirect(url);
}
