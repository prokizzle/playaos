import { NextResponse } from "next/server";

import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

/**
 * Portal middleware — resolves org from subdomain and enforces Clerk auth.
 *
 * Extracts the subdomain slug from the host header and forwards it as
 * x-org-host so server components can resolve org context via getOrgContext().
 * Must use NextResponse.next({ request: { headers } }) to forward headers to
 * server components — setting headers on the response sends them to the browser only.
 */

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

const isPublicRoute = createRouteMatcher(["/login(.*)", "/login/sso-callback(.*)", "/apply(.*)"]);

export default clerkMiddleware(async (auth, request) => {
  const host = request.headers.get("host") ?? "";
  const hostname = host.split(":")[0]; // strip port for local dev

  // Extract subdomain slug: "camp-name.playaos.app" -> "camp-name"
  let subdomain: string;
  if (hostname.endsWith(`.${BASE_DOMAIN}`)) {
    subdomain = hostname.slice(0, hostname.length - BASE_DOMAIN.length - 1);
  } else if (hostname === "localhost" || hostname === "127.0.0.1") {
    subdomain = process.env.DEV_ORG_SLUG ?? "dev";
  } else {
    subdomain = hostname;
  }

  // Forward x-org-host as a request header so server components can read it via headers()
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-org-host", subdomain);

  if (!isPublicRoute(request)) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", request.nextUrl.pathname);
    await auth.protect({ unauthenticatedUrl: loginUrl.toString() });
  }

  return NextResponse.next({
    request: { headers: requestHeaders },
  });
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
