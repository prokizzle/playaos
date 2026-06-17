import { type NextRequest, NextResponse } from "next/server";

import {
  extractBearerToken,
  looksLikeSupabaseJwt,
  supabaseClaimsToOrgContext,
  verifySupabaseJwt,
} from "@playa-os/auth/supabase";
import { BASE_DOMAIN } from "@playa-os/shared";
import { type CookieOptionsWithName, createServerClient } from "@supabase/ssr";

/**
 * Portal middleware — resolves org from subdomain and enforces Supabase auth.
 *
 * Normalizes the org hostname and forwards it as `x-org-host` so server
 * components / server actions can resolve org context via
 * `resolveOrgFromHost()` from `@playa-os/portal-auth/org-context` (used inside
 * `requirePortalAuth()` from `@playa-os/portal-auth/portal`).
 *
 * Must use NextResponse.next({ request: { headers } }) to forward headers to
 * server components — setting headers on the response sends them to the browser only.
 */

// Platform-console paths that must not be served on an org portal host.
const PUBLIC_ROUTES = ["/login", "/login/sso-callback", "/apply", "/api/health", "/api/status"];
const PLATFORM_ROUTES = ["/dashboard", "/billing", "/orgs", "/settings", "/team"];

function isRoute(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some((route) => isRoute(pathname, route));
}

function isPlatformRoute(pathname: string): boolean {
  return PLATFORM_ROUTES.some((route) => isRoute(pathname, route));
}

// React Server Component requests (soft navigations + link prefetches) set the
// `RSC` header. Next sends these via fetch(), which cannot follow the
// cross-origin redirect /login -> auth app (CORS-blocked), so a redirect here
// silently kills the navigation. We answer these with a bare 401 instead.
function isRscRequest(request: NextRequest): boolean {
  return request.headers.get("rsc") === "1";
}

function getSupabaseUrl(): string {
  const value = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!value) throw new Error("NEXT_PUBLIC_SUPABASE_URL is required");
  return value;
}

function getSupabasePublishableKey(): string {
  const value = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!value) {
    throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY is required");
  }
  return value;
}

function getSupabaseCookieOptions(): CookieOptionsWithName {
  const baseOptions = { path: "/", sameSite: "lax" as const };
  if (!BASE_DOMAIN || BASE_DOMAIN === "localhost" || BASE_DOMAIN.endsWith(".localhost")) {
    return baseOptions;
  }
  return { ...baseOptions, domain: `.${BASE_DOMAIN}` };
}

async function forwardVerifiedSupabaseToken(token: string | null, requestHeaders: Headers): Promise<boolean> {
  if (!token) return false;
  if (!looksLikeSupabaseJwt(token)) return false;

  const verified = await verifySupabaseJwt(token);
  if (!verified.ok) return false;

  // Authenticate on a verified session identity. A camp's org is a function of
  // the request host, not the global Supabase session, so `requirePortalAuth`
  // resolves the profile downstream by (supabaseUserId, org-from-host). Org/profile
  // JWT claims are therefore an optional fast-path — not a requirement. Direct
  // (session-mode) logins carry no org claims; demanding them here caused the
  // portal-doesn't-recognize-the-session redirect loop (PLA-647).
  requestHeaders.set("x-playaos-auth-provider", "supabase");
  requestHeaders.set("x-playaos-supabase-user-id", verified.claims.sub);
  requestHeaders.set("x-playaos-supabase-token", token);

  const orgContext = supabaseClaimsToOrgContext(verified.claims);
  if (orgContext.ok) {
    requestHeaders.set("x-playaos-org-id", orgContext.context.orgId);
    requestHeaders.set("x-playaos-profile-id", orgContext.context.profileId);
  }
  return true;
}

function clearInternalAuthHeaders(requestHeaders: Headers) {
  requestHeaders.delete("x-playaos-auth-provider");
  requestHeaders.delete("x-playaos-org-id");
  requestHeaders.delete("x-playaos-profile-id");
  requestHeaders.delete("x-playaos-supabase-user-id");
  requestHeaders.delete("x-playaos-supabase-token");
}

async function authenticateSupabase(request: NextRequest, requestHeaders: Headers) {
  const bearerToken = extractBearerToken(request.headers.get("authorization"));
  if (await forwardVerifiedSupabaseToken(bearerToken, requestHeaders)) {
    return { authenticated: true, response: NextResponse.next({ request: { headers: requestHeaders } }) };
  }

  const cookieResponse = NextResponse.next();
  const supabase = createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    cookieOptions: getSupabaseCookieOptions(),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          request.cookies.set(name, value);
          cookieResponse.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session?.access_token) {
    return { authenticated: false, response: cookieResponse };
  }

  const authenticated = await forwardVerifiedSupabaseToken(session.access_token, requestHeaders);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  for (const cookie of cookieResponse.cookies.getAll()) {
    response.cookies.set(cookie);
  }

  return {
    authenticated,
    response,
  };
}

function redirectWithCookies(url: URL, cookiesFrom: NextResponse) {
  const response = NextResponse.redirect(url);
  for (const cookie of cookiesFrom.cookies.getAll()) {
    response.cookies.set(cookie);
  }
  return response;
}

export default async function middleware(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  const hostname = host.split(":")[0]; // strip port for local dev

  // Normalize the org hostname for downstream resolveOrgFromHost. For a
  // *.${BASE_DOMAIN} request we forward the full hostname (no port — the
  // port would break the subdomain extraction). For localhost dev we
  // synthesize a slug.${BASE_DOMAIN} hostname so the same code path can
  // resolve org via subdomain. Custom domains forward as-is (also no port).
  let orgHost: string;
  if (hostname.endsWith(`.${BASE_DOMAIN}`)) {
    orgHost = hostname;
  } else if (hostname === "localhost" || hostname === "127.0.0.1") {
    orgHost = `${process.env.DEV_ORG_SLUG ?? "dev"}.${BASE_DOMAIN}`;
  } else {
    orgHost = hostname;
  }

  // Forward x-org-host as a request header so server components can read it via headers()
  const requestHeaders = new Headers(request.headers);
  clearInternalAuthHeaders(requestHeaders);
  requestHeaders.set("x-org-host", orgHost);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);

  if (isPlatformRoute(request.nextUrl.pathname)) {
    return NextResponse.redirect(new URL("/admin/dashboard", request.url));
  }

  if (!isPublicRoute(request.nextUrl.pathname)) {
    const authResult = await authenticateSupabase(request, requestHeaders);
    if (authResult.authenticated) return authResult.response;

    // Never redirect an RSC fetch: the /login route 308s cross-origin to the
    // auth app, which CORS-fails the fetch and leaves the link dead until a hard
    // refresh. A 401 makes the App Router drop a failed prefetch quietly and
    // fall back to a full-page navigation on a real click — which then redirects
    // top-level through auth without tripping CORS.
    if (isRscRequest(request)) {
      const unauthorized = new NextResponse(null, { status: 401 });
      for (const cookie of authResult.response.cookies.getAll()) {
        unauthorized.cookies.set(cookie);
      }
      return unauthorized;
    }

    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", request.nextUrl.pathname);
    return redirectWithCookies(loginUrl, authResult.response);
  }

  return NextResponse.next({
    request: { headers: requestHeaders },
  });
}

export const config = {
  matcher: [
    // Skip Next.js internals, the PWA manifest, and all static files. The
    // manifest is fetched without credentials, so routing it through auth would
    // 302 it cross-origin to the auth app and trip CORS.
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|webmanifest|txt|xml)$).*)",
  ],
};
