import { type NextRequest, NextResponse } from "next/server";

import {
  applySessionNoStore,
  createSupabaseCacheHeaders,
  type SupabaseCacheHeaders,
} from "@playa-os/shared/supabase-cache-headers";
import { withFetchTimeout } from "@playa-os/shared/supabase-timeout";
import { createServerClient } from "@supabase/ssr";

import { getSupabaseCookieOptions, getSupabasePublishableKey, getSupabaseUrl } from "./lib/supabase-env";

// `/api/axiom` is the browser log proxy (ADR-137): no session needed, the handler validates and rate-limits input.
const PUBLIC_ROUTES = ["/login", "/login/sso-callback", "/api/health", "/api/status", "/api/axiom"];

function isRoute(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some((route) => isRoute(pathname, route));
}

async function hasVerifiedSupabaseSession(
  request: NextRequest,
): Promise<{ authenticated: boolean; response: NextResponse; cacheHeaders: SupabaseCacheHeaders }> {
  const response = NextResponse.next();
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
          response.cookies.set(name, value, options);
        }
        cacheHeaders.record(headers);
      },
    },
  });

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) {
    return { authenticated: false, response: cacheHeaders.applyTo(response), cacheHeaders };
  }

  return { authenticated: true, response: cacheHeaders.applyTo(response), cacheHeaders };
}

// The redirect depends on the session, so it is private and no-store whether or not cookies were rotated.
function redirectWithCookies(url: URL, cookiesFrom: NextResponse, cacheHeaders: SupabaseCacheHeaders) {
  const response = NextResponse.redirect(url);
  for (const cookie of cookiesFrom.cookies.getAll()) {
    response.cookies.set(cookie);
  }
  return applySessionNoStore(cacheHeaders.applyTo(response));
}

function preventAuthenticatedResponseCaching(response: NextResponse) {
  response.headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Expires", "0");
  return response;
}

export default async function middleware(request: NextRequest) {
  if (isPublicRoute(request.nextUrl.pathname)) return NextResponse.next();

  const authResult = await hasVerifiedSupabaseSession(request);
  if (authResult.authenticated) return preventAuthenticatedResponseCaching(authResult.response);

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("return_to", `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return redirectWithCookies(loginUrl, authResult.response, authResult.cacheHeaders);
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
