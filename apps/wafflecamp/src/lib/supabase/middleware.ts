import { type NextRequest, NextResponse } from "next/server";

import { createServerClient } from "@supabase/ssr";

import { profileHasAdminPortalAccess } from "@/lib/auth/admin-portal-access";
import { logDebug, logError } from "@/lib/errors/logger";
import { isDeadSessionError } from "@/lib/errors/session";
import type { CurrentMember } from "@/lib/playaos/domains/session";
import {
  EVENT_SELECTION_COOKIE,
  EVENT_SELECTION_HEADER,
  encodeEventSelection,
  selectEvent,
} from "@/lib/playaos/event-selection";
import { globalBackend } from "@/lib/playaos/flag";
import { resolveProxySession } from "@/lib/playaos/oauth/proxy-session";
import { SESSION_COOKIE_OPTIONS } from "@/lib/playaos/oauth/session-cookie";
import { getProxyMember } from "@/lib/playaos/proxy-member";
import { getProfileById, PROFILE_FIELDS } from "@/lib/queries";
import type { Database } from "@/types/database";

import { applySessionNoStore, createSupabaseCacheHeaders } from "./cache-headers";
import { getSupabasePublishableKey, getSupabaseUrl } from "./env";
import { withFetchTimeout } from "./fetch-timeout";

// Role hierarchy levels (higher number = more permissions)
// super_admin kept as alias for stale JWTs during migration window
const ROLE_LEVELS: Record<string, number> = {
  applicant: 1,
  member: 2,
  admin: 3,
  super_admin: 3,
};

type UserRole = keyof typeof ROLE_LEVELS;

/**
 * Check if a user role meets or exceeds the required role level
 */
function hasRole(userRole: string | null, requiredRole: UserRole): boolean {
  const userLevel = ROLE_LEVELS[userRole ?? "applicant"] ?? 0;
  const requiredLevel = ROLE_LEVELS[requiredRole] ?? 0;
  return userLevel >= requiredLevel;
}

/** PlayaOS sign-in routes (ADR-102); they manage their own cookies. */
const PLAYAOS_AUTH_PATH = "/auth/playaos";

// Public routes that don't require auth
const PUBLIC_ROUTES = [
  "/schedule",
  "/login",
  "/auth/callback",
  "/auth/verify",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/auth/not-registered",
  // Without this an unauthenticated hit on /auth/playaos/* redirects to sign-in, which loops.
  PLAYAOS_AUTH_PATH,
  "/apply",
  "/support",
  "/terms",
  "/privacy",
  "/unsubscribed",
  "/sentry-example-page",
  "/checkout",
  "/embed",
  "/sign",
  "/about",
  "/events",
  "/gallery",
  "/join",
  "/api/sanity",
  "/api/og", // OG preview images for shared links — static branded cards, no data
  "/api/axiom", // browser log proxy (ADR-137); replaces next-axiom's /_axiom
  "/monitoring",
  "/oauth/consent", // OAuth consent page handles its own auth via getUser()
];

function isUnder(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

function isPublicPath(pathname: string): boolean {
  return pathname === "/" || PUBLIC_ROUTES.some((route) => isUnder(pathname, route));
}

/**
 * Extract user info from JWT (avoids network call). `roleClaim` is `user_role`
 * on legacy tokens and `profile_role` on PlayaOS ones.
 */
function parseJwt(
  accessToken: string | undefined,
  roleClaim = "user_role",
): { sub: string | null; role: string | null } {
  if (!accessToken) return { sub: null, role: null };

  try {
    // JWT format: header.payload.signature
    const payload = accessToken.split(".")[1];
    if (!payload) return { sub: null, role: null };

    // Decode base64 payload
    const decoded = JSON.parse(atob(payload));

    // Treat expired tokens as unauthenticated so the redirect happens in
    // middleware (which Next.js handles correctly for RSC requests) rather
    // than in a server component (which returns HTML that breaks Flight format).
    if (decoded.exp != null) {
      const exp = Number(decoded.exp);
      if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
        return { sub: null, role: null };
      }
    }

    return {
      sub: decoded.sub ?? null,
      role: decoded[roleClaim] ?? null,
    };
  } catch {
    return { sub: null, role: null };
  }
}

export async function updateSession(request: NextRequest) {
  // Preserve the legacy alias; the independent PlayaOS web deployment serves this host directly.
  const host = request.headers.get("host") ?? "";
  if (globalBackend() === "legacy" && host === "app.wafflecamp.com" && !request.nextUrl.pathname.startsWith("/api/")) {
    const url = request.nextUrl.clone();
    url.host = "wafflecamp.com";
    url.port = "";
    return NextResponse.redirect(url, 308);
  }

  // Under PLAYAOS_BACKEND=playaos the session is the sealed PlayaOS cookie and
  // the legacy Supabase session is never read (ADR-102). Keyed on the global
  // flag like every other cutover gate; `resolveBackend()` would throw on a
  // stray per-domain override in production and 500 every request.
  if (globalBackend() === "playaos") {
    return updatePlayaosSession(request);
  }

  const nextWithRequestHeaders = (): NextResponse => {
    return NextResponse.next({
      request: {
        headers: request.headers,
      },
    });
  };

  let supabaseResponse = nextWithRequestHeaders();
  const cacheHeaders = createSupabaseCacheHeaders();
  // Every response leaving the legacy path keeps the library's cache headers once a cookie was rotated.
  const withCacheHeaders = (response: NextResponse): NextResponse => cacheHeaders.applyTo(response);
  // A redirect or gate that depends on the session is private and no-store every time.
  const sessionRedirect = (response: NextResponse): NextResponse => applySessionNoStore(withCacheHeaders(response));

  // Must use the same URL the browser sees so cookie names match
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || getSupabaseUrl();
  const supabaseAnonKey = getSupabasePublishableKey();

  if (!supabaseUrl || !supabaseAnonKey) {
    // In middleware, we can't throw - log error and return early
    logError(new Error("Supabase environment variables not configured"), {
      action: "middleware.updateSession",
      extra: { hasUrl: !!supabaseUrl, hasKey: !!supabaseAnonKey },
    });
    return supabaseResponse;
  }

  const supabase = createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    global: { fetch: withFetchTimeout() },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cacheHeaders.record(headers);
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        const existingCookies = supabaseResponse.cookies.getAll();
        supabaseResponse = nextWithRequestHeaders();
        for (const cookie of existingCookies) {
          supabaseResponse.cookies.set(cookie.name, cookie.value);
        }
        for (const { name, value, options } of cookiesToSet) {
          supabaseResponse.cookies.set(name, value, options);
        }
      },
    },
  });

  const pathname = request.nextUrl.pathname;

  const isPublicRoute = isPublicPath(pathname);

  // Always call getSession() so the Supabase SSR client can refresh
  // expired access tokens and write updated cookies to the response.
  // Without this, public pages (marketing, login) see stale tokens.
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  // If refresh token is invalid (e.g., after switching Supabase domains), clear stale cookies.
  // Do this before the public-route check so marketing pages don't keep sending dead cookies.
  if (isDeadSessionError(sessionError)) {
    logDebug("Stale session detected, clearing cookies", { action: "updateSession" });

    if (isPublicRoute) {
      // On public pages just scrub the cookies — no redirect needed
      for (const cookie of request.cookies.getAll()) {
        if (cookie.name.startsWith("sb-")) {
          supabaseResponse.cookies.set(cookie.name, "", { maxAge: 0, path: "/" });
        }
      }
      return applySessionNoStore(withCacheHeaders(supabaseResponse));
    }

    // Protected route — redirect to login
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("redirect", pathname);
    const response = NextResponse.redirect(url);
    for (const cookie of request.cookies.getAll()) {
      if (cookie.name.startsWith("sb-")) {
        response.cookies.set(cookie.name, "", { maxAge: 0, path: "/" });
      }
    }
    return sessionRedirect(response);
  }

  // If accessing public route, allow (after session refresh above)
  if (isPublicRoute) {
    return withCacheHeaders(supabaseResponse);
  }

  // Parse JWT to get user ID and role (no network call)
  const { sub: userId, role: jwtRole } = parseJwt(session?.access_token);

  logDebug(`${pathname} userId: ${userId ?? "none"} jwtRole: ${jwtRole}`, { action: "updateSession" });

  // If not authenticated and accessing protected route, redirect to login
  if (!userId) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("redirect", pathname + request.nextUrl.search);
    return sessionRedirect(NextResponse.redirect(url));
  }

  // Use role from JWT, fallback to DB query only if not in JWT
  let userRole = jwtRole;
  if (!userRole) {
    try {
      const { data } = await getProfileById(supabase, userId, PROFILE_FIELDS.forRole);
      userRole = (data as unknown as { role: string } | null)?.role ?? "applicant";
    } catch (error) {
      logError(error, {
        action: "middleware.updateSession.fetchRole",
        extra: { userId },
      });
      userRole = "applicant";
    }
  }

  // Admin routes: admin-level JWT, or profile grants portal access (scoped admin_roles / is_developer).
  if (pathname.startsWith("/admin")) {
    if (!hasRole(userRole, "admin")) {
      try {
        const { data: profileRow } = await getProfileById(supabase, userId, "role, admin_roles, is_developer");
        const profile = profileRow as {
          role: string | null;
          admin_roles: unknown;
          is_developer?: boolean | null;
        } | null;
        if (!profileHasAdminPortalAccess(profile)) {
          const url = request.nextUrl.clone();
          url.pathname = "/member/dashboard";
          return sessionRedirect(NextResponse.redirect(url));
        }
      } catch (error) {
        logError(error, {
          action: "middleware.updateSession.adminPortalGate",
          extra: { userId },
        });
        const url = request.nextUrl.clone();
        url.pathname = "/member/dashboard";
        return sessionRedirect(NextResponse.redirect(url));
      }
    }
  }

  // Member routes require member or admin role
  if (pathname.startsWith("/member")) {
    if (!hasRole(userRole, "member")) {
      const url = request.nextUrl.clone();
      url.pathname = "/apply";
      return sessionRedirect(NextResponse.redirect(url));
    }
  }

  return withCacheHeaders(supabaseResponse);
}

function redirectTo(request: NextRequest, pathname: string): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  return NextResponse.redirect(url);
}

/**
 * The request proxy under `PLAYAOS_BACKEND=playaos` (ADR-102 step 7).
 *
 * Reads the sealed PlayaOS session cookie, refreshing it when it expires
 * within a minute. A refreshed session is written onto the forwarded request
 * (so `getMemberToken()` in this request's server components sees the new
 * token) and onto every response that leaves here, including redirects, so the
 * rotated refresh token is never dropped. A failed refresh writes nothing; see
 * `resolveProxySession`.
 *
 * The role comes from the token's `profile_role` claim when present. That is a
 * routing hint only — `memberAuth` re-derives role and status on every API
 * call — and the cookie's authenticated encryption is what keeps it from being
 * forged. Without the claim, PlayaOS `GET /members/me` decides, at most once
 * per request.
 */
async function updatePlayaosSession(request: NextRequest): Promise<NextResponse> {
  const pathname = request.nextUrl.pathname;
  // Only this proxy decides the member shell's event; a client-sent value never reaches a page.
  request.headers.delete(EVENT_SELECTION_HEADER);
  if (isUnder(pathname, PLAYAOS_AUTH_PATH)) {
    return NextResponse.next();
  }

  const { session, writes } = await resolveProxySession(request.cookies.getAll());
  for (const { name, value, maxAge } of writes) {
    if (maxAge > 0) {
      request.cookies.set(name, value);
    } else {
      request.cookies.delete(name);
    }
  }
  // A response that rotates the sealed session cookie must not sit in a shared cache (playa-0i3qp.11.92).
  const persist = (response: NextResponse): NextResponse => {
    for (const { name, value, maxAge } of writes) {
      response.cookies.set(name, value, { ...SESSION_COOKIE_OPTIONS, maxAge });
    }
    return writes.length > 0 ? applySessionNoStore(response) : response;
  };
  // A redirect or gate that depends on the session is private and no-store every time.
  const sessionGate = (response: NextResponse): NextResponse => applySessionNoStore(persist(response));
  const forward = (): NextResponse => persist(NextResponse.next({ request: { headers: request.headers } }));

  if (isPublicPath(pathname)) {
    return forward();
  }

  const accessToken = session?.accessToken;
  const { sub: userId, role: claimRole } = parseJwt(accessToken, "profile_role");

  logDebug(`${pathname} userId: ${userId ?? "none"} profileRole: ${claimRole}`, { action: "updatePlayaosSession" });

  if (!userId || !accessToken) {
    if (pathname.startsWith("/api/")) {
      return sessionGate(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    }
    const url = request.nextUrl.clone();
    url.pathname = `${PLAYAOS_AUTH_PATH}/start`;
    url.search = "";
    url.searchParams.set("next", pathname + request.nextUrl.search);
    return sessionGate(NextResponse.redirect(url));
  }

  let member: Promise<CurrentMember | null> | undefined;
  const loadMember = (): Promise<CurrentMember | null> => {
    member ??= getProxyMember(accessToken);
    return member;
  };

  let userRole = claimRole;
  if (!userRole) {
    try {
      userRole = (await loadMember())?.role ?? "applicant";
    } catch (error) {
      logError(error, {
        action: "middleware.updateSession.fetchRole",
        extra: { userId, backend: "playaos" },
      });
      userRole = "applicant";
    }
  }

  // Admin routes: admin-level role, or the member's profile grants portal access (scoped admin_roles / is_developer).
  if (pathname.startsWith("/admin") && !hasRole(userRole, "admin")) {
    try {
      const current = await loadMember();
      const hasAccess = profileHasAdminPortalAccess(
        current && { role: current.role, admin_roles: current.adminRoles, is_developer: current.isDeveloper },
      );
      if (!hasAccess) {
        return sessionGate(redirectTo(request, "/member/dashboard"));
      }
    } catch (error) {
      logError(error, {
        action: "middleware.updateSession.adminPortalGate",
        extra: { userId, backend: "playaos" },
      });
      return sessionGate(redirectTo(request, "/member/dashboard"));
    }
  }

  // Member routes require member or admin role
  if (pathname.startsWith("/member") && !hasRole(userRole, "member")) {
    return sessionGate(redirectTo(request, "/apply"));
  }

  if (isUnder(pathname, "/member")) return forwardWithEventSelection(request, forward);
  return forward();
}

/**
 * Forward a `/member` request with its selected event (playa-0i3qp.11.109): the link's `?eventId=`,
 * else the remembered cookie, as `EVENT_SELECTION_HEADER`. The proxy never writes the cookie: the
 * proxy cannot know whether the API accepts the pair, so the shell remembers a link selection only
 * after its read succeeds (`rememberEventSelection`, #2509 review).
 */
function forwardWithEventSelection(request: NextRequest, forward: () => NextResponse): NextResponse {
  const selection = selectEvent(request.nextUrl.searchParams, request.cookies.get(EVENT_SELECTION_COOKIE)?.value);
  const header = encodeEventSelection(selection);
  if (header !== null) request.headers.set(EVENT_SELECTION_HEADER, header);
  return forward();
}
