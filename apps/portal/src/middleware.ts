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

import {
  EVENT_CONTEXT_COOKIE,
  eventContextCookieOptions,
  INVALID_EVENT_ID_SENTINEL,
  parseEventContextPreference,
  parseUrlEventSelection,
  SELECTED_YEAR_HEADER,
  urlEventSelectionQuery,
} from "./lib/event-context-cookie";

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
  "/api/axiom", // browser log proxy (ADR-137): no session needed, the handler validates and rate-limits input
];
const PLATFORM_ROUTES = ["/dashboard", "/orgs", "/settings", "/team"];

function isRoute(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

const READ_METHODS = new Set(["GET", "HEAD"]);

function isMemberApiWrite(request: NextRequest): boolean {
  return isRoute(request.nextUrl.pathname, "/api/member") && !READ_METHODS.has(request.method);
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

// A link prefetch is not the user choosing anything, so it never writes the event preference.
function isPrefetchRequest(request: NextRequest): boolean {
  if (request.headers.get("next-router-prefetch") === "1") return true;
  if (request.headers.get("purpose") === "prefetch") return true;
  return (request.headers.get("sec-purpose") ?? "").includes("prefetch");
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
  requestHeaders.delete(SELECTED_YEAR_HEADER);
}

/**
 * The path a signed-out request returns to after login (playa-0i3qp.11.121, .11.124): its pathname
 * plus a valid event selection, so a shared link survives sign-in. That is one well-formed
 * `eventId`, or on /member/* one valid `year`. Every other parameter, and a repeated or malformed
 * selection, is dropped: the return target stays a path the login route and the auth app accept,
 * never arbitrary query input.
 */
function loginReturnPath(url: URL): string {
  const selection = parseUrlEventSelection(url.searchParams, isRoute(url.pathname, "/member"));
  if (selection.kind !== "event" && selection.kind !== "year") return url.pathname;
  return `${url.pathname}${urlEventSelectionQuery(selection)}`;
}

/**
 * Forward the request's event selection (ADR-132, playa-0i3qp.11.124). Precedence: a non-empty
 * `?eventId=`, then a bare `?year=` (/member/* only), then the remembered cookie.
 *
 * A repeated `eventId` (or, on /member/*, `year`) or a malformed value is forwarded as the
 * not-found sentinel, so the page is a 404. The count is checked first: `?eventId=A&eventId=B` is
 * never A. An explicit empty `?eventId=` or `?year=` clears: the request reads as no selection, never
 * the cookie, and on /member/* it forwards `x-playaos-event-context-source: url` so the member
 * shell clears the remembered value once it renders. A remembered `year:<Y>` is forwarded on
 * /member/* only; elsewhere it reads as none.
 *
 * A write to /api/member/* (any method but GET or HEAD) never falls back to the cookie
 * (playa-0i3qp.11.136): it takes an explicit `?eventId=`, else the configured year (or 409), as a
 * cookie-less mobile call does. The cookie is the last event another tab selected, not the event
 * the form that sent the write rendered. Reads keep the fallback.
 */
function setEventContextHeaders(request: NextRequest, requestHeaders: Headers) {
  const isMemberPath = isRoute(request.nextUrl.pathname, "/member");
  const selection = parseUrlEventSelection(request.nextUrl.searchParams, isMemberPath);
  switch (selection.kind) {
    case "event":
      requestHeaders.set("x-playaos-event-id", selection.eventId);
      requestHeaders.set("x-playaos-event-context-source", "url");
      return;
    case "invalid":
      // Header values are ByteStrings. Forward a UUID-shaped miss for malformed explicit IDs so
      // downstream authorization returns not-found instead of middleware throwing on CR/LF/Unicode.
      requestHeaders.set("x-playaos-event-id", INVALID_EVENT_ID_SENTINEL);
      requestHeaders.set("x-playaos-event-context-source", "url");
      return;
    case "year":
      requestHeaders.set(SELECTED_YEAR_HEADER, String(selection.year));
      requestHeaders.set("x-playaos-event-context-source", "url");
      return;
    case "clear":
      if (isMemberPath) requestHeaders.set("x-playaos-event-context-source", "url");
      return;
    case "none":
      break;
  }

  if (isMemberApiWrite(request)) return;
  const preference = parseEventContextPreference(request.cookies.get(EVENT_CONTEXT_COOKIE)?.value);
  if (preference?.kind === "event") {
    requestHeaders.set("x-playaos-event-id", preference.eventId);
    requestHeaders.set("x-playaos-event-context-source", "preference");
  } else if (preference?.kind === "year" && isMemberPath) {
    requestHeaders.set(SELECTED_YEAR_HEADER, String(preference.year));
    requestHeaders.set("x-playaos-event-context-source", "preference");
  }
}

/**
 * Remember an admin's `?eventId=` (playa-0i3qp.11.124). Only /admin/* writes here, and only for an
 * authenticated request that is not a prefetch:
 * - /member/* remembers after the shell rendered ready (RememberEventSelection), so a rejected
 *   selection is never kept;
 * - /api/* reads a selection and never chooses one (Bearer clients send `?eventId=` on every call);
 * - a prefetch or the logged-out redirect/401 is not the user choosing an event.
 * The admin write cannot tell an unknown well-formed UUID from a real one; the admin pages 404 it,
 * and a later paramless request ignores an unusable preference.
 */
function persistEventContextPreference(response: NextResponse, request: NextRequest) {
  if (!isRoute(request.nextUrl.pathname, "/admin") || isPrefetchRequest(request)) return response;
  // Admin has no year selection. A repeated or malformed `eventId` is rejected by the page-scoped
  // event resolver and must not poison (or clear) the user's previously valid preference.
  const selection = parseUrlEventSelection(request.nextUrl.searchParams, false);
  const secure = request.nextUrl.protocol === "https:";
  if (selection.kind === "clear") {
    response.cookies.set(EVENT_CONTEXT_COOKIE, "", eventContextCookieOptions(secure, 0));
  } else if (selection.kind === "event") {
    response.cookies.set(EVENT_CONTEXT_COOKIE, selection.eventId, eventContextCookieOptions(secure));
  }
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
    const applied = cacheHeaders.applyTo(response);
    // The logged-out redirect and 401 copy this response's cookies: only a signed-in request remembers.
    return {
      authenticated,
      response: authenticated ? persistEventContextPreference(applied, request) : applied,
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

  return NextResponse.next({
    request: { headers: requestHeaders },
  });
}

export const config = {
  matcher: [
    // Next requires a static literal here. Only the real static prefixes and the exact files in
    // `public/` skip the middleware. A blanket extension exclusion (`.*\\.png$`) also matched
    // dynamic routes like `/admin/members/x.png`, which then ran without the middleware's header
    // stripping or session check (PORTAL-01). The manifest is fetched without credentials, so
    // routing it through auth would 302 it cross-origin to the auth app and trip CORS.
    "/((?!_next/static/|_next/image(?:/|$)|(?:favicon\\.ico|manifest\\.webmanifest|robots\\.txt|sitemap\\.xml|apple-touch-icon\\.png|favicon-16\\.png|favicon-32\\.png|icon-120\\.png|icon-192\\.png|icon-512\\.png|icon-monochrome-512\\.png|logo-nav\\.png|logo-nav\\.webp)$).*)",
  ],
};
