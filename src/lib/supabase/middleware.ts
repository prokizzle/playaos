import { type NextRequest, NextResponse } from "next/server";

import { createServerClient } from "@supabase/ssr";

import { logDebug, logError } from "@/lib/errors/logger";
import type { Database } from "@/types/database";

import { getSupabasePublishableKey, getSupabaseUrl } from "./env";

// Role hierarchy levels (higher number = more permissions)
const ROLE_LEVELS: Record<string, number> = {
  applicant: 1,
  member: 2,
  admin: 3,
  super_admin: 4,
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

/**
 * Extract user info from JWT (avoids network call)
 */
function parseJwt(accessToken: string | undefined): { sub: string | null; role: string | null } {
  if (!accessToken) return { sub: null, role: null };

  try {
    // JWT format: header.payload.signature
    const payload = accessToken.split(".")[1];
    if (!payload) return { sub: null, role: null };

    // Decode base64 payload
    const decoded = JSON.parse(atob(payload));
    return {
      sub: decoded.sub ?? null,
      role: decoded.user_role ?? null,
    };
  } catch {
    return { sub: null, role: null };
  }
}

// Cookie domain for cross-subdomain auth. Set COOKIE_DOMAIN (e.g. ".example.com") when needed.
const cookieDomain = process.env.COOKIE_DOMAIN ?? undefined;

export async function updateSession(request: NextRequest) {
  // Sanity draft preview: allow minimal shell in member layout when ?_sanity_c is present
  if (request.nextUrl.searchParams.has("_sanity_c")) {
    request.headers.set("x-sanity-preview", "1");
  }

  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabaseUrl = getSupabaseUrl();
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
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        supabaseResponse = NextResponse.next({
          request,
        });
        for (const { name, value, options } of cookiesToSet) {
          supabaseResponse.cookies.set(name, value, {
            ...options,
            domain: cookieDomain,
          });
        }
      },
    },
  });

  const pathname = request.nextUrl.pathname;

  // Public routes that don't require auth
  const publicRoutes = [
    "/login",
    "/auth/callback",
    "/auth/verify",
    "/auth/forgot-password",
    "/auth/reset-password",
    "/apply",
    "/terms",
    "/privacy",
    "/unsubscribed",
    "/sentry-example-page",
    "/checkout",
  ];
  const isPublicRoute = pathname === "/" || publicRoutes.some((route) => pathname.startsWith(route));

  // If accessing public route, allow
  if (isPublicRoute) {
    return supabaseResponse;
  }

  // Get session from cookies (no network call)
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  // If refresh token is invalid (e.g., after switching Supabase domains), clear stale cookies
  if (sessionError?.code === "refresh_token_not_found" || sessionError?.code === "bad_jwt") {
    logDebug("Stale session detected, clearing cookies and redirecting to login", { action: "updateSession" });
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("redirect", pathname);
    const response = NextResponse.redirect(url);
    // Clear all Supabase auth cookies
    for (const cookie of request.cookies.getAll()) {
      if (cookie.name.startsWith("sb-")) {
        response.cookies.set(cookie.name, "", {
          maxAge: 0,
          domain: cookieDomain,
          path: "/",
        });
      }
    }
    return response;
  }

  // Parse JWT to get user ID and role (no network call)
  const { sub: userId, role: jwtRole } = parseJwt(session?.access_token);

  logDebug(`${pathname} userId: ${userId ?? "none"} jwtRole: ${jwtRole}`, { action: "updateSession" });

  // If not authenticated and accessing protected route, redirect to login
  if (!userId) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("redirect", pathname);
    return NextResponse.redirect(url);
  }

  // Use role from JWT, fallback to DB query only if not in JWT
  let userRole = jwtRole;
  if (!userRole) {
    try {
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", userId).single();
      userRole = profile?.role ?? "applicant";
    } catch (error) {
      logError(error, {
        action: "middleware.updateSession.fetchRole",
        extra: { userId },
      });
      userRole = "applicant";
    }
  }

  // Admin routes require admin or super_admin role
  if (pathname.startsWith("/admin")) {
    if (!hasRole(userRole, "admin")) {
      const url = request.nextUrl.clone();
      url.pathname = "/member/dashboard";
      return NextResponse.redirect(url);
    }
  }

  // Member routes require member, admin, or super_admin role
  if (pathname.startsWith("/member")) {
    if (!hasRole(userRole, "member")) {
      const url = request.nextUrl.clone();
      url.pathname = "/apply";
      return NextResponse.redirect(url);
    }
  }

  return supabaseResponse;
}
