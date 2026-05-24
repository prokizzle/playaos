import { NextResponse } from "next/server";

import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

// Routes that never need auth — check both portal and platform paths
const isPublicRoute = createRouteMatcher([
  "/",
  "/camp",
  "/apply(.*)",
  "/api/webhooks/(.*)",
  "/api/cron/(.*)",
  "/api/booking/(.*)",
  "/api/orgs/slug-check",
  "/terms",
  "/privacy",
  "/unsubscribed",
  "/studio(.*)",
  "/sign(.*)",
  "/login(.*)",
  "/waitlist(.*)",
  "/_axiom(.*)",
  "/monitoring(.*)",
]);

// Auth routes that always belong on the platform host (app.) — never the marketing
// host. Visiting these on the marketing domain redirects the user to the platform.
const isAuthRoute = createRouteMatcher(["/login(.*)", "/sign-up(.*)", "/sign-in(.*)"]);

// Routes that belong exclusively to each domain
const isPortalRoute = createRouteMatcher(["/admin(.*)", "/member(.*)"]);
// Routes that belong exclusively to the platform console.
// NOTE: These are root-level paths only. Portal settings live at /admin/settings/*
// and /member/settings/* — they are already covered by isPortalRoute above.
// Do NOT add a portal page at /settings or /team without updating this matcher.
const isPlatformRoute = createRouteMatcher([
  "/dashboard(.*)",
  "/billing(.*)",
  "/orgs(.*)",
  "/settings(.*)",
  "/team(.*)",
]);

export default clerkMiddleware(async (auth, request) => {
  const host = request.headers.get("host") ?? "";
  const hostname = host.split(":")[0];

  // --- Platform console (app.), local dev (localhost), and local SSL dev (local.) ---
  if (hostname === `app.${BASE_DOMAIN}` || hostname === `local.${BASE_DOMAIN}` || hostname === "localhost") {
    // Portal routes don't belong on the platform domain
    if (isPortalRoute(request)) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    if (request.nextUrl.pathname === "/") {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    if (!isPublicRoute(request)) await auth.protect();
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
    return NextResponse.rewrite(new URL("/camp", request.url));
  }
  if (!isPublicRoute(request)) {
    await auth.protect();
  }
  return NextResponse.next();
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
