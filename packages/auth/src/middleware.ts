/**
 * Next.js middleware helper for Cognito auth.
 *
 * Replaces clerkMiddleware() from @clerk/nextjs/server.
 *
 * Usage in the app's middleware file:
 *
 *   import { authMiddleware } from "@playa-os/auth";
 *
 *   export default authMiddleware({
 *     publicRoutes: ["/", "/apply(.*)", "/api/webhooks/(.*)"],
 *   });
 *
 *   export const config = { matcher: [...] };
 */

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { verifyCognitoToken } from "./jwt";
import type { AuthMiddlewareOptions } from "./types";
import { AUTH_COOKIES } from "./types";

/**
 * Match a pathname against a list of route patterns.
 * Supports basic glob patterns like "/api/webhooks/(.*)" and "/apply(.*)".
 */
function matchesRoute(pathname: string, patterns: string[]): boolean {
  return patterns.some((pattern) => {
    // Convert route pattern to regex
    // Escape special chars except ( ) . * which are used as glob syntax
    const regexStr = `^${pattern.replace(/[[\]{}+?^$|#\\]/g, "\\$&")}$`;
    const regex = new RegExp(regexStr);
    return regex.test(pathname);
  });
}

/**
 * Create a Next.js middleware function that handles Cognito authentication.
 *
 * This middleware:
 *   1. Checks if the route is public or ignored
 *   2. Validates the access token cookie
 *   3. Redirects to login if no valid session on protected routes
 *   4. Sets x-org-host header from subdomain for org portal routes
 *   5. Forwards user info in request headers for server components
 */
export function authMiddleware(options?: AuthMiddlewareOptions) {
  const publicRoutes = options?.publicRoutes ?? [];
  const ignoredRoutes = options?.ignoredRoutes ?? [];

  return async (request: NextRequest): Promise<NextResponse> => {
    const { pathname } = request.nextUrl;

    // Skip ignored routes entirely
    if (ignoredRoutes.length > 0 && matchesRoute(pathname, ignoredRoutes)) {
      return NextResponse.next();
    }

    const isPublic = matchesRoute(pathname, publicRoutes);
    const accessToken = request.cookies.get(AUTH_COOKIES.ACCESS_TOKEN)?.value;

    // Build updated request headers
    const requestHeaders = new Headers(request.headers);

    // Set x-org-host from subdomain (same as current proxy.ts behavior)
    const host = request.headers.get("host") ?? "";
    requestHeaders.set("x-org-host", host);

    // Validate token if present
    let authenticated = false;
    if (accessToken) {
      try {
        const payload = await verifyCognitoToken(accessToken);
        authenticated = true;

        // Forward user info in request headers for server components
        requestHeaders.set("x-cognito-sub", payload.sub);
        if (payload.email) {
          requestHeaders.set("x-user-email", payload.email);
        }
        if (payload["custom:orgId"]) {
          requestHeaders.set("x-user-org-id", payload["custom:orgId"]);
        }
        if (payload["custom:role"]) {
          requestHeaders.set("x-user-role", payload["custom:role"]);
        }
        if (payload["custom:profileId"]) {
          requestHeaders.set("x-user-profile-id", payload["custom:profileId"]);
        }
      } catch (_error) {
        authenticated = false;
      }
    }

    // Redirect to login if protected route and not authenticated
    if (!isPublic && !authenticated) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }

    return NextResponse.next({
      request: { headers: requestHeaders },
    });
  };
}

/**
 * Helper to create a route matcher function (similar to Clerk's createRouteMatcher).
 * Returns a function that checks if a request matches any of the given patterns.
 */
export function createRouteMatcher(patterns: string[]) {
  return (request: NextRequest): boolean => {
    return matchesRoute(request.nextUrl.pathname, patterns);
  };
}
