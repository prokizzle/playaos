import { NextResponse } from "next/server";

import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import {
  extractBearerToken,
  looksLikeSupabaseJwt,
  supabaseClaimsToOrgContext,
  verifySupabaseJwt,
} from "@playa-os/auth/supabase";

/**
 * Portal middleware — resolves org from subdomain and enforces Clerk auth.
 *
 * Normalizes the org hostname and forwards it as `x-org-host` so server
 * components / server actions can resolve org context via
 * `resolveOrgFromHost()` from `@playa-os/portal-auth/org-context` (used inside
 * `requirePortalAuth()` from `@playa-os/portal-auth/portal`).
 *
 * Must use NextResponse.next({ request: { headers } }) to forward headers to
 * server components — setting headers on the response sends them to the browser only.
 */

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

const isPublicRoute = createRouteMatcher(["/login(.*)", "/login/sso-callback(.*)", "/apply(.*)"]);

// Platform-console paths that must not be served on an org portal host.
const isPlatformRoute = createRouteMatcher([
  "/dashboard(.*)",
  "/billing(.*)",
  "/orgs(.*)",
  "/settings(.*)",
  "/team(.*)",
]);

async function hasVerifiedSupabaseBearer(request: Request, requestHeaders: Headers): Promise<boolean> {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) return false;
  if (!looksLikeSupabaseJwt(token)) return false;

  const verified = await verifySupabaseJwt(token);
  if (!verified.ok) return false;

  const orgContext = supabaseClaimsToOrgContext(verified.claims);
  if (!orgContext.ok) return false;

  requestHeaders.set("x-playaos-auth-provider", "supabase");
  requestHeaders.set("x-playaos-org-id", orgContext.context.orgId);
  requestHeaders.set("x-playaos-profile-id", orgContext.context.profileId);
  requestHeaders.set("x-playaos-supabase-user-id", orgContext.context.supabaseUserId);
  return true;
}

export default clerkMiddleware(async (auth, request) => {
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
  requestHeaders.set("x-org-host", orgHost);
  const hasSupabaseBearer = await hasVerifiedSupabaseBearer(request, requestHeaders);

  if (isPlatformRoute(request)) {
    return NextResponse.redirect(new URL("/admin/dashboard", request.url));
  }

  if (!isPublicRoute(request) && !hasSupabaseBearer) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", request.nextUrl.pathname);
    const session = await auth.protect({ unauthenticatedUrl: loginUrl.toString() });

    // Block deactivated users via Clerk publicMetadata — no DB round-trip.
    const metadata = session.sessionClaims?.publicMetadata as { status?: string } | undefined;
    const status = metadata?.status;
    if (status === "inactive" || status === "rejected") {
      return NextResponse.redirect(new URL("/login?error=account_deactivated", request.url));
    }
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
