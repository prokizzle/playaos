import { type NextRequest, NextResponse } from "next/server";

import {
  extractBearerToken,
  looksLikeSupabaseJwt,
  supabaseClaimsToOrgContext,
  verifySupabaseJwt,
} from "@playa-os/auth/supabase";
import { BASE_DOMAIN } from "@playa-os/shared";
import {
  applySessionNoStore,
  createSupabaseCacheHeaders,
  type SupabaseCacheHeaders,
} from "@playa-os/shared/supabase-cache-headers";
import { withFetchTimeout } from "@playa-os/shared/supabase-timeout";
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
const PUBLIC_ROUTES = [
  "/login",
  "/login/sso-callback",
  "/apply",
  "/confirm/shelter",
  "/schedule",
  "/api/health",
  "/api/status",
  "/api/webhooks",
  "/api/calendar",
];
const PLATFORM_ROUTES = ["/dashboard", "/billing", "/orgs", "/settings", "/team"];
const EVENT_CONTEXT_COOKIE = "playaos-event-context";
const INVALID_EVENT_ID_SENTINEL = "00000000-0000-0000-0000-000000000000";
const EVENT_ID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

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

// A top-level document navigation is the only request we let trigger a token
// refresh. Everything else — RSC prefetches/soft-navigations and parallel
// sub-resource / `/api/*` fetches — arrives concurrently; letting each call
// getUser() would race Supabase's single-use refresh token and log the user
// out. `Sec-Fetch-Dest: document` marks a real page load; fall back to the
// Accept header only where Sec-Fetch-* is unavailable.
function isDocumentNavigation(request: NextRequest): boolean {
  if (isRscRequest(request)) return false;
  const dest = request.headers.get("sec-fetch-dest");
  if (dest) return dest === "document";
  return (request.headers.get("accept") ?? "").includes("text/html");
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

  // Forward the OAuth `client_id` claim so `requirePortalAuth` can apply the ADR-058
  // confused-deputy guard on THIS path too. Without it the forwarded-header branch
  // short-circuits before the guarded bearer branch, and a DCR-client token would be
  // accepted as a portal session (PLA-964). Forward whenever the claim is a string —
  // including an empty one — so a malformed OAuth token still fails closed downstream
  // rather than being mistaken for a bare session token.
  if (typeof verified.claims.client_id === "string") {
    requestHeaders.set("x-playaos-supabase-client-id", verified.claims.client_id.trim());
  }

  const orgContext = supabaseClaimsToOrgContext(verified.claims);
  if (orgContext.ok) {
    requestHeaders.set("x-playaos-org-id", orgContext.context.orgId);
    requestHeaders.set("x-playaos-profile-id", orgContext.context.profileId);
  }
  return true;
}

function clearInternalContextHeaders(requestHeaders: Headers) {
  requestHeaders.delete("x-playaos-auth-provider");
  requestHeaders.delete("x-playaos-org-id");
  requestHeaders.delete("x-playaos-profile-id");
  requestHeaders.delete("x-playaos-supabase-user-id");
  requestHeaders.delete("x-playaos-supabase-token");
  requestHeaders.delete("x-playaos-supabase-client-id");
  requestHeaders.delete("x-playaos-event-id");
  requestHeaders.delete("x-playaos-event-context-source");
}

/**
 * The path a signed-out request returns to after login (playa-0i3qp.11.121): the pathname plus an
 * `eventId` that appears exactly once and is a UUID, so an event-scoped deep link reopens its event.
 * Every other parameter, and a malformed or repeated `eventId`, is dropped: the return target stays
 * a path the login route and the auth app accept, never arbitrary query input.
 */
function loginReturnPath(url: URL): string {
  const eventIds = url.searchParams.getAll("eventId");
  const eventId = eventIds.length === 1 ? eventIds[0] : undefined;
  if (eventId === undefined || !EVENT_ID_PATTERN.test(eventId)) return url.pathname;
  return `${url.pathname}?${new URLSearchParams({ eventId })}`;
}

function setEventContextHeaders(request: NextRequest, requestHeaders: Headers) {
  const hasQueryEventId = request.nextUrl.searchParams.has("eventId");
  const queryEventId = request.nextUrl.searchParams.get("eventId")?.trim();
  const preferenceEventId = request.cookies.get(EVENT_CONTEXT_COOKIE)?.value.trim();
  const eventId = hasQueryEventId ? queryEventId : preferenceEventId;
  if (eventId) {
    if (EVENT_ID_PATTERN.test(eventId)) {
      requestHeaders.set("x-playaos-event-id", eventId);
      requestHeaders.set("x-playaos-event-context-source", hasQueryEventId ? "url" : "preference");
    } else if (hasQueryEventId) {
      // Header values are ByteStrings. Forward a UUID-shaped miss for malformed explicit IDs so
      // downstream authorization returns not-found instead of middleware throwing on CR/LF/Unicode.
      requestHeaders.set("x-playaos-event-id", INVALID_EVENT_ID_SENTINEL);
      requestHeaders.set("x-playaos-event-context-source", "url");
    }
  }
}

function persistEventContextPreference(response: NextResponse, request: NextRequest) {
  if (!request.nextUrl.searchParams.has("eventId")) return response;

  const eventId = request.nextUrl.searchParams.get("eventId")?.trim();
  if (!eventId) {
    response.cookies.set(EVENT_CONTEXT_COOKIE, "", {
      httpOnly: true,
      maxAge: 0,
      path: "/",
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
    });
    return response;
  }

  // Malformed explicit IDs are rejected by the page-scoped event resolver and must not poison
  // (or clear) the user's previously valid navigation preference.
  if (!EVENT_ID_PATTERN.test(eventId)) return response;

  response.cookies.set(EVENT_CONTEXT_COOKIE, eventId, {
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
  });
  return response;
}

async function authenticateSupabase(request: NextRequest, requestHeaders: Headers) {
  const bearerToken = extractBearerToken(request.headers.get("authorization"));
  if (await forwardVerifiedSupabaseToken(bearerToken, requestHeaders)) {
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    return {
      authenticated: true,
      response: persistEventContextPreference(response, request),
      cacheHeaders: createSupabaseCacheHeaders(),
    };
  }

  const cookieResponse = NextResponse.next();
  const cacheHeaders = createSupabaseCacheHeaders();
  const supabase = createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    global: { fetch: withFetchTimeout() },
    cookieOptions: getSupabaseCookieOptions(),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value, options } of cookiesToSet) {
          request.cookies.set(name, value);
          cookieResponse.cookies.set(name, value, options);
        }
        cacheHeaders.record(headers);
      },
    },
  });

  // Build the result, copying any cookies Supabase rotated onto cookieResponse.
  // A token refresh (getUser below) writes fresh auth cookies through the setAll
  // adapter above; those must ride back on the response or the browser keeps the
  // stale, expired cookie and every subsequent request re-refreshes.
  const withCookies = (authenticated: boolean) => {
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    for (const cookie of cookieResponse.cookies.getAll()) {
      response.cookies.set(cookie);
    }
    return {
      authenticated,
      response: persistEventContextPreference(cacheHeaders.applyTo(response), request),
      cacheHeaders,
    };
  };

  // Fast path: decode the cookie session locally (getSession does no network)
  // and verify the JWT signature ourselves. While the access token is unexpired
  // this is the whole story — zero round-trips to the Auth server on the hot path.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session?.access_token && (await forwardVerifiedSupabaseToken(session.access_token, requestHeaders))) {
    return withCookies(true);
  }

  // Slow path: no valid local token. The cookie session may simply be expired
  // with a still-valid refresh token — the root cause of PLA-773, where a
  // logged-in user gets bounced to /login because the access token lapsed and
  // nothing ever refreshed it. getUser() contacts the Auth server and, on an
  // expired access token, rotates it via the refresh endpoint and commits the
  // new cookies through setAll above.
  //
  // Gate the refresh to top-level document navigations. RSC prefetches and
  // parallel `/api/*` / sub-resource fetches arrive concurrently; letting each
  // one refresh would race Supabase's single-use refresh token and log the user
  // out. Non-document requests skip the refresh here — an unauthenticated RSC
  // result becomes a bare 401 upstream, and the real refresh happens once, on the
  // full-page navigation the dropped request falls back to.
  if (!isDocumentNavigation(request)) {
    return withCookies(false);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return withCookies(false);
  }

  // getUser() refreshed the token; re-read the now-rotated session and forward
  // the fresh access token downstream.
  const {
    data: { session: refreshed },
  } = await supabase.auth.getSession();
  const authenticated = refreshed?.access_token
    ? await forwardVerifiedSupabaseToken(refreshed.access_token, requestHeaders)
    : false;
  return withCookies(authenticated);
}

// The redirect depends on the session, so it is private and no-store whether or not cookies were rotated.
function redirectWithCookies(url: URL, cookiesFrom: NextResponse, cacheHeaders: SupabaseCacheHeaders) {
  const response = NextResponse.redirect(url);
  for (const cookie of cookiesFrom.cookies.getAll()) {
    response.cookies.set(cookie);
  }
  return applySessionNoStore(cacheHeaders.applyTo(response));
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
  clearInternalContextHeaders(requestHeaders);
  requestHeaders.set("x-org-host", orgHost);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);
  setEventContextHeaders(request, requestHeaders);

  if (isPlatformRoute(request.nextUrl.pathname)) {
    return NextResponse.redirect(new URL("/admin/dashboard", request.url));
  }

  if (!isPublicRoute(request.nextUrl.pathname)) {
    const authResult = await authenticateSupabase(request, requestHeaders);
    if (authResult.authenticated) {
      if (request.nextUrl.pathname === "/member/settings/account") {
        const accountUrl = request.nextUrl.clone();
        accountUrl.pathname = "/account/settings";
        return redirectWithCookies(accountUrl, authResult.response, authResult.cacheHeaders);
      }
      return authResult.response;
    }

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
      return applySessionNoStore(authResult.cacheHeaders.applyTo(unauthorized));
    }

    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", loginReturnPath(request.nextUrl));
    return redirectWithCookies(loginUrl, authResult.response, authResult.cacheHeaders);
  }

  return persistEventContextPreference(
    NextResponse.next({
      request: { headers: requestHeaders },
    }),
    request,
  );
}

export const config = {
  matcher: [
    // Skip Next.js internals, the PWA manifest, and all static files. The
    // manifest is fetched without credentials, so routing it through auth would
    // 302 it cross-origin to the auth app and trip CORS.
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|webmanifest|txt|xml)$).*)",
  ],
};
