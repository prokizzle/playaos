import { type NextRequest, NextResponse } from "next/server";

import { type CookieOptionsWithName, createServerClient } from "@supabase/ssr";

const BASE_DOMAIN = normalizeHostname(process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app");

// Routes that never need auth — check both portal and platform paths.
const PUBLIC_ROUTES = [
  "/",
  "/camp",
  "/apply",
  "/api/health",
  "/api/status",
  "/api/auth/exchange",
  "/api/auth/refresh",
  "/api/webhooks",
  "/api/cron",
  "/api/booking",
  "/api/orgs/slug-check",
  "/terms",
  "/privacy",
  "/unsubscribed",
  "/studio",
  "/sign-in",
  "/sign-up",
  "/sign-out",
  "/login",
  "/_axiom",
  "/monitoring",
];

// Auth routes that always belong on the platform host (app.) — never the marketing
// host. Visiting these on the marketing domain redirects the user to the platform.
const AUTH_ROUTES = ["/login", "/sign-up", "/sign-in"];

// Routes that belong exclusively to each domain
const PORTAL_ROUTES = ["/admin", "/member"];
// Routes that belong exclusively to the platform console.
// NOTE: These are root-level paths only. Portal settings live at /admin/settings/*
// and /member/settings/* — they are already covered by isPortalRoute above.
// Do NOT add a portal page at /settings or /team without updating this matcher.
const PLATFORM_ROUTES = ["/dashboard", "/billing", "/orgs", "/settings", "/team"];

function normalizeHostname(value: string): string {
  return value.split(":")[0]?.toLowerCase() ?? "";
}

function isRoute(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

function isPublicRoute(request: NextRequest): boolean {
  return PUBLIC_ROUTES.some((route) => isRoute(request.nextUrl.pathname, route));
}

function isAuthRoute(request: NextRequest): boolean {
  return AUTH_ROUTES.some((route) => isRoute(request.nextUrl.pathname, route));
}

function isRetiredWaitlistRoute(request: NextRequest): boolean {
  return isRoute(request.nextUrl.pathname, "/waitlist");
}

function isPortalRoute(request: NextRequest): boolean {
  return PORTAL_ROUTES.some((route) => isRoute(request.nextUrl.pathname, route));
}

function isPlatformRoute(request: NextRequest): boolean {
  return PLATFORM_ROUTES.some((route) => isRoute(request.nextUrl.pathname, route));
}

function getSupabaseUrl(): string {
  const value = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!value) throw new Error("NEXT_PUBLIC_SUPABASE_URL is required");
  return value;
}

function getSupabasePublishableKey(): string {
  const value = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!value) {
    throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY is required");
  }
  return value;
}

function getSupabaseCookieOptions(hostname: string): CookieOptionsWithName {
  const baseOptions = { path: "/", sameSite: "lax" as const, secure: process.env.NODE_ENV === "production" };
  const normalizedHostname = normalizeHostname(hostname);
  const isBaseDomainHost = normalizedHostname === BASE_DOMAIN || normalizedHostname.endsWith(`.${BASE_DOMAIN}`);
  if (!isBaseDomainHost || BASE_DOMAIN === "localhost" || BASE_DOMAIN.endsWith(".localhost")) return baseOptions;
  return { ...baseOptions, domain: `.${BASE_DOMAIN}` };
}

function orgHostRequestHeaders(request: NextRequest): Headers {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete("x-playaos-org-id");
  const host = request.headers.get("host");
  if (host) requestHeaders.set("x-org-host", host);
  return requestHeaders;
}

function getSupabaseUserOrgId(
  user: { app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown> } | null,
): string | null {
  const appOrgId = user?.app_metadata?.org_id;
  if (typeof appOrgId === "string" && appOrgId.trim()) return appOrgId.trim();
  return null;
}

function copyResponseCookies(source: NextResponse, target: NextResponse): NextResponse {
  for (const cookie of source.cookies.getAll()) {
    target.cookies.set(cookie);
  }
  return target;
}

async function hasVerifiedSupabaseSession(
  request: NextRequest,
  requestHeaders?: Headers,
): Promise<{ authenticated: boolean; response: NextResponse }> {
  const response = requestHeaders ? NextResponse.next({ request: { headers: requestHeaders } }) : NextResponse.next();
  const supabase = createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    cookieOptions: getSupabaseCookieOptions(request.nextUrl.hostname),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  const orgId = getSupabaseUserOrgId(user);
  if (error || !user) return { authenticated: false, response };

  if (!requestHeaders) return { authenticated: true, response };

  if (orgId) {
    requestHeaders.set("x-playaos-org-id", orgId);
    return {
      authenticated: true,
      response: copyResponseCookies(response, NextResponse.next({ request: { headers: requestHeaders } })),
    };
  }

  return { authenticated: false, response };
}

function redirectWithCookies(url: URL, cookiesFrom: NextResponse) {
  const response = NextResponse.redirect(url);
  for (const cookie of cookiesFrom.cookies.getAll()) {
    response.cookies.set(cookie);
  }
  return response;
}

function preventAuthenticatedResponseCaching(response: NextResponse) {
  response.headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Expires", "0");
  return response;
}

async function requireSupabaseSession(request: NextRequest, requestHeaders?: Headers) {
  const authResult = await hasVerifiedSupabaseSession(request, requestHeaders);
  if (authResult.authenticated) return preventAuthenticatedResponseCaching(authResult.response);

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("return_to", `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return redirectWithCookies(loginUrl, authResult.response);
}

export default async function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  const hostname = normalizeHostname(host);

  if (isRetiredWaitlistRoute(request)) {
    return new NextResponse("Gone", { status: 410 });
  }

  // --- Platform console (app.), local dev (localhost), and local SSL dev (local.) ---
  if (hostname === `app.${BASE_DOMAIN}` || hostname === `local.${BASE_DOMAIN}` || hostname === "localhost") {
    // Portal routes don't belong on the platform domain
    if (isPortalRoute(request)) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    if (request.nextUrl.pathname === "/") {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    if (!isPublicRoute(request)) return requireSupabaseSession(request);
    return NextResponse.next();
  }

  // --- Marketing site (www. or base domain) ---
  if (hostname === BASE_DOMAIN || hostname === `www.${BASE_DOMAIN}`) {
    // Portal routes don't belong on the marketing site
    if (isPortalRoute(request)) {
      return NextResponse.redirect(new URL("/", request.url));
    }
    // Platform routes belong on app. even when requested from the marketing host.
    if (isPlatformRoute(request)) {
      const platformUrl = new URL(request.url);
      platformUrl.hostname = `app.${BASE_DOMAIN}`;
      return NextResponse.redirect(platformUrl);
    }
    // Auth routes belong on the platform — preserve path + query when redirecting.
    // The platform login page handles the already-signed-in case server-side.
    if (isAuthRoute(request)) {
      const platformUrl = new URL(request.url);
      platformUrl.hostname = `app.${BASE_DOMAIN}`;
      return NextResponse.redirect(platformUrl);
    }
    if (request.nextUrl.pathname === "/m") {
      return NextResponse.redirect(new URL("/", request.url), 308);
    }
    return NextResponse.next();
  }

  // --- Org portal hosts (subdomain / custom domain) ---
  // Portal traffic is served by playa-os-portal (apps/portal).
  if (isPlatformRoute(request)) {
    const platformUrl = new URL(request.url);
    platformUrl.hostname = `app.${BASE_DOMAIN}`;
    return NextResponse.redirect(platformUrl);
  }
  if (isPortalRoute(request)) {
    return new NextResponse("Not Found", { status: 404 });
  }
  if (request.nextUrl.pathname === "/") {
    return NextResponse.rewrite(new URL("/camp", request.url), {
      request: { headers: orgHostRequestHeaders(request) },
    });
  }
  const requestHeaders = orgHostRequestHeaders(request);
  if (!isPublicRoute(request)) {
    return requireSupabaseSession(request, requestHeaders);
  }
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
