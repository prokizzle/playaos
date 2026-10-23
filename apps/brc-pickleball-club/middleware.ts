// middleware.ts
// Gates /admin/:path* and /member/:path*. Reads playaos_session cookie,
// verifies the inner idToken. On expiry refresh inline (so server-action POSTs
// don't lose their body to a 307). The flow (parse → refresh → verify) is
// shared; only the final authorization predicate differs by path: /admin →
// isBrcAdmin, /member → isBrcMember. Wrong-role → /admin-403 (reused as a
// generic 403); everything else → /sign-in.

import { NextResponse, type NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import {
  verifyIdToken,
  isBrcAdmin,
  isBrcMember,
  type SessionClaims,
} from "@/lib/playaos/verify";
import { SESSION_COOKIE, refreshSession } from "@/lib/playaos/session";
import { safeNext } from "@/lib/playaos/redirect-safe";

export const config = {
  matcher: ["/((?!api|_next/|favicon.ico|robots.txt|sitemap.xml|.*\\..*).*)"],
};

// Pick the authorization predicate for the requested tree. /member admits any
// BRC member (members + admins); /admin still requires admin. Default to the
// stricter admin check for anything else the matcher might catch.
function authorizerFor(
  pathname: string,
): (claims: SessionClaims) => boolean {
  return pathname.startsWith("/member") ? isBrcMember : isBrcAdmin;
}

const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days; mirror session.ts

type SessionPayload = {
  idToken: string;
  // Optional — public OAuth clients (PKCE-only) don't issue refresh tokens;
  // those sessions force a fresh /sign-in on expiry instead.
  refreshToken?: string;
  expiresAt: string;
};

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const host = req.headers.get("host")?.split(":")[0].toLowerCase();
  if (host === "www.brcpickleballclub.com") {
    const url = new URL(req.url);
    url.hostname = "brcpickleballclub.com";
    return NextResponse.redirect(url, 308);
  }

  if (pathname.startsWith("/ingest")) {
    return NextResponse.next();
  }

  if (pathname !== "/" && pathname.endsWith("/")) {
    const url = new URL(pathname.slice(0, -1), req.url);
    url.search = req.nextUrl.search;
    return NextResponse.redirect(url, 308);
  }

  if (pathname === "/admin-403") {
    return NextResponse.next();
  }

  if (!pathname.startsWith("/admin") && !pathname.startsWith("/member")) {
    return NextResponse.next();
  }

  const authorize = authorizerFor(pathname);
  const raw = req.cookies.get(SESSION_COOKIE)?.value;
  if (!raw) return redirectToSignIn(req);

  let payload: SessionPayload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return redirectToSignIn(req);
  }
  if (!payload.idToken || !payload.expiresAt) {
    return redirectToSignIn(req);
  }

  // Expired → swap inline so POST/server-action requests don't lose their body
  // to a 307 redirect (which clients won't follow with the original method+body).
  // Public clients without refreshToken can't be refreshed — re-auth via /sign-in.
  if (Date.parse(payload.expiresAt) <= Date.now()) {
    if (!payload.refreshToken) return redirectToSignIn(req);
    const refreshed = await refreshSession(payload.refreshToken);
    if (!refreshed) return redirectToSignIn(req);
    // Verify the refreshed idToken before letting the request through.
    try {
      const claims = await verifyIdToken(refreshed.idToken);
      if (!authorize(claims)) {
        return NextResponse.redirect(new URL("/admin-403", req.url));
      }
    } catch (err) {
      Sentry.captureException(err, {
        level: "warning",
        tags: { kind: "playaos", op: "middleware-verify-post-refresh" },
      });
      return redirectToSignIn(req);
    }
    const refreshedJson = JSON.stringify(refreshed);
    // Propagate the refreshed session to the request headers so getSession() in
    // server components/actions doesn't see the expired one and trigger a redirect/error.
    const requestHeaders = new Headers(req.headers);
    const cookies = req.cookies.getAll();
    let found = false;
    const encodedSessionJson = encodeURIComponent(refreshedJson);
    const cookieHeader = cookies
      .map((c) => {
        if (c.name === SESSION_COOKIE) {
          found = true;
          return `${c.name}=${encodedSessionJson}`;
        }
        // getAll() returns decoded values; re-encode so the receiving
        // RequestCookies parser decodes back to the original (no double-decode
        // corruption for values containing %, ;, =, spaces, etc.).
        return `${c.name}=${encodeURIComponent(c.value)}`;
      })
      .join("; ");

    requestHeaders.set(
      "cookie",
      found
        ? cookieHeader
        : `${SESSION_COOKIE}=${encodedSessionJson}${cookieHeader ? "; " : ""}${cookieHeader}`,
    );

    const response = NextResponse.next({
      request: { headers: requestHeaders },
    });
    response.cookies.set(SESSION_COOKIE, refreshedJson, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: COOKIE_MAX_AGE_SECONDS,
    });
    return response;
  }

  try {
    const claims = await verifyIdToken(payload.idToken);
    if (!authorize(claims)) {
      return NextResponse.redirect(new URL("/admin-403", req.url));
    }
    return NextResponse.next();
  } catch (err) {
    // Bad signature / unknown kid / network blip on JWKS → fail closed.
    // Capture so a sustained outage (e.g. JWKS endpoint down) is visible
    // instead of looking like routine user-bounces.
    Sentry.captureException(err, {
      level: "warning",
      tags: { kind: "playaos", op: "middleware-verify" },
    });
    return redirectToSignIn(req);
  }
}

function redirectToSignIn(req: NextRequest) {
  const url = new URL("/sign-in", req.url);
  url.searchParams.set(
    "return_to",
    safeNext(req.nextUrl.pathname + req.nextUrl.search),
  );
  return NextResponse.redirect(url);
}
