import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

/**
 * Portal middleware — resolves org from subdomain and enforces auth.
 *
 * In the AWS architecture, auth is handled by @playa-os/auth (Cognito).
 * The middleware extracts the subdomain from the host header and forwards it
 * as x-org-host so server components can resolve the org context.
 */

const PUBLIC_ROUTES = ["/login", "/login/sso-callback", "/apply"];

function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

export default async function middleware(request: NextRequest) {
  const host = request.headers.get("host") || "";
  const hostname = host.split(":")[0]; // strip port for local dev

  // Extract subdomain: "camp-name.playaos.app" -> "camp-name"
  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";
  let subdomain = hostname;
  if (hostname.endsWith(`.${baseDomain}`)) {
    subdomain = hostname.replace(`.${baseDomain}`, "");
  } else if (hostname === "localhost" || hostname === "127.0.0.1") {
    // Local dev: use a default or env-provided org slug
    subdomain = process.env.DEV_ORG_SLUG ?? "dev";
  }

  // Forward x-org-host as a REQUEST header so server components can read it via headers().
  // Must use NextResponse.next({ request: { headers } }) — setting on response headers
  // sends them to the browser only, not to server components.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-org-host", subdomain);

  // TODO: Integrate @playa-os/auth middleware for Cognito session validation
  // For now, public routes are accessible without auth; all others will need auth.
  if (!isPublicRoute(request.nextUrl.pathname)) {
    // TODO: Validate Cognito session token
    // const session = await validateSession(request);
    // if (!session) {
    //   return NextResponse.redirect(new URL("/login", request.url));
    // }
  }

  return NextResponse.next({
    request: { headers: requestHeaders },
  });
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
